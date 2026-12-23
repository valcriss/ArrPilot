import {
  lstat,
  open,
  opendir,
  realpath,
  statfs,
  unlink,
} from "node:fs/promises";
import { constants } from "node:fs";
import { Buffer } from "node:buffer";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { dailyBackupWindow } from "./local-daily-backup-rehearsal.mjs";
import {
  formatRecoveryArchiveName,
  parseRecoveryArchiveName,
} from "./local-recovery-collection.mjs";
import {
  createSealedRecoveryArchiveUnderLease,
  preflightSealedRecoveryArchive,
} from "./local-recovery-sealed.mjs";

const maxAttempts = 3;
const maxJournalDays = 366;
const maxArchiveEntries = 256;
const journalApplicationId = 0x4150424b; // APBK, distinct from application DB
const defaultRetention = { daily: 7, weekly: 4, monthly: 6 };
function validateRetention(requested = defaultRetention) {
  if (
    !requested ||
    Object.keys(requested).length !== 3 ||
    !["daily", "weekly", "monthly"].every(
      (key) =>
        Number.isSafeInteger(requested[key]) &&
        requested[key] >= 1 &&
        requested[key] <= { daily: 30, weekly: 12, monthly: 12 }[key],
    )
  )
    throw failure();
  return {
    daily: requested.daily,
    weekly: requested.weekly,
    monthly: requested.monthly,
  };
}
function periods(label) {
  const day = Date.parse(label + "T00:00:00Z") / 86400000;
  const [year, month] = label.split("-").map(Number);
  return {
    daily: day,
    weekly: Math.floor((day + 3) / 7),
    monthly: year * 12 + month - 1,
  };
}

const absent = async (path) =>
  lstat(path, { bigint: true }).catch((error) => {
    if (error?.code === "ENOENT") return null;
    throw error;
  });
const failure = () => Error("LIVE_BACKUP_PRIVATE_CONFIG");
const fingerprint = (stat) =>
  [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
const privateRegular = (stat) =>
  stat?.isFile() && stat.nlink === 1n && (stat.mode & 0o077n) === 0n;
async function directory(path) {
  if (
    typeof path !== "string" ||
    path !== resolve(path) ||
    (await realpath(path)) !== path
  )
    throw failure();
  const stat = await lstat(path, { bigint: true });
  if (!stat.isDirectory() || (stat.mode & 0o077n) !== 0n) throw failure();
  return stat;
}
export async function validateLiveBackupConfiguration(database, options) {
  const { archives, scratch, journal, timeZone } = options;
  if (
    typeof journal !== "string" ||
    journal !== resolve(journal) ||
    database !== (await realpath(database))
  )
    throw failure();
  const databaseDir = dirname(database);
  const [a, s, j, d] = await Promise.all([
    directory(archives),
    directory(scratch),
    directory(dirname(journal)),
    lstat(databaseDir, { bigint: true }),
  ]);
  if (
    new Set([a, s, j, d].map((stat) => [stat.dev, stat.ino].join(":"))).size !==
      4 ||
    (await statfs(scratch, { bigint: true })).type !== 0x01021994n
  )
    throw failure();
  const existing = await absent(journal);
  if (existing) {
    if (!privateRegular(existing)) throw failure();
    // Header ownership is checked without opening SQLite for write. A
    // crash-left rollback journal is allowed to recover only after this
    // private application-owned identity is proven.
    const handle = await open(
      journal,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const header = Buffer.alloc(100);
    try {
      const current = await handle.stat({ bigint: true });
      const { bytesRead } = await handle.read(header, 0, header.length, 0);
      if (
        !privateRegular(current) ||
        fingerprint(current) !== fingerprint(existing) ||
        bytesRead !== 100 ||
        header.subarray(0, 16).toString("ascii") !== "SQLite format 3\0" ||
        header.readUInt32BE(60) !== 1 ||
        header.readUInt32BE(68) !== journalApplicationId
      )
        throw failure();
    } finally {
      header.fill(0);
      await handle.close();
    }
  }
  // Validate time zone before reserving any persistent work.
  dailyBackupWindow(Date.now(), timeZone);
  return {
    archives,
    scratch,
    journal,
    timeZone,
    retention: validateRetention(options.retention),
  };
}
function assertJournal(db) {
  db.exec("PRAGMA trusted_schema=OFF");
  if (
    db.prepare("PRAGMA application_id").get().application_id !==
      journalApplicationId ||
    db.prepare("PRAGMA user_version").get().user_version !== 1
  )
    throw failure();
  const names = db
    .prepare(
      "SELECT name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map((row) => row.name);
  if (names.join(",") !== "live_backup_config,live_daily_backup")
    throw failure();
  for (const [table, columns] of [
    ["live_backup_config", "id,zone,enabled_at"],
    [
      "live_daily_backup",
      "day,archive,attempts,stage,attempted_at,verified_at,proof",
    ],
  ]) {
    if (
      db
        .prepare("PRAGMA table_info(" + table + ")")
        .all()
        .map((row) => row.name)
        .join(",") !== columns
    )
      throw failure();
  }
}
async function journalDatabase(path) {
  const h = await open(path, "wx", 0o600).catch((error) => {
    if (error?.code === "EEXIST") return null;
    throw error;
  });
  await h?.close();
  if (!privateRegular(await absent(path))) throw failure();
  const db = new DatabaseSync(path, { allowExtension: false, timeout: 0 });
  try {
    if (h)
      db.exec(`PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE;
      PRAGMA application_id=${journalApplicationId}; PRAGMA user_version=1;
      CREATE TABLE live_backup_config (id INTEGER PRIMARY KEY CHECK(id=1), zone TEXT NOT NULL, enabled_at INTEGER NOT NULL);
      CREATE TABLE live_daily_backup (
        day TEXT PRIMARY KEY, archive TEXT NOT NULL UNIQUE,
        attempts INTEGER NOT NULL CHECK(attempts BETWEEN 0 AND 3), stage TEXT NOT NULL CHECK(stage IN ('pending','verified','failed','pruned')),
        attempted_at INTEGER, verified_at INTEGER, proof TEXT
      ); COMMIT;`);
    assertJournal(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
async function transaction(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = await work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
async function report(db, paths, now, day, options) {
  const cfg = db
    .prepare("SELECT enabled_at FROM live_backup_config WHERE id=1")
    .get();
  const latest = db
    .prepare("SELECT * FROM live_daily_backup ORDER BY day DESC LIMIT 1")
    .get();
  const verified = db
    .prepare(
      "SELECT * FROM live_daily_backup WHERE stage='verified' ORDER BY verified_at DESC LIMIT 1",
    )
    .get();
  let availability = "unknown";
  let keyVerificationFailed = false;
  if (verified) {
    const at = parseRecoveryArchiveName(String(verified.archive).slice(0, -4));
    if (
      at !== null &&
      String(verified.archive) === formatRecoveryArchiveName(at) + ".enc"
    ) {
      const current = await absent(join(paths.archives, verified.archive));
      availability =
        privateRegular(current) && fingerprint(current) === verified.proof
          ? "verified"
          : "missing-or-changed";
      if (
        availability === "verified" &&
        options.verifyExistingArchive === true
      ) {
        try {
          await preflightSealedRecoveryArchive(
            paths.archives,
            verified.archive,
            paths.scratch,
            options.loadArchiveKey,
            options.loadVault,
          );
          const after = await absent(join(paths.archives, verified.archive));
          if (!privateRegular(after) || fingerprint(after) !== verified.proof)
            availability = "missing-or-changed";
        } catch {
          availability = "unknown";
          keyVerificationFailed = true;
        }
      }
    }
  }
  const lastSuccessAtMs = verified ? Number(verified.verified_at) : null;
  const lastAttemptAtMs =
    latest?.attempted_at == null ? null : Number(latest.attempted_at);
  return {
    enabled: true,
    state:
      keyVerificationFailed || latest?.stage === "failed"
        ? "failed"
        : latest?.stage === "pending"
          ? "pending"
          : availability,
    archiveEvidence: availability,
    lastSuccessAtMs,
    lastAttemptAtMs,
    attemptsToday: latest?.day === day ? Number(latest.attempts) : 0,
    overdue:
      now - (lastSuccessAtMs ?? Number(cfg.enabled_at)) > 48 * 60 * 60 * 1000,
  };
}
/** Only journal-owned, unchanged, previously authenticated archives can
 * be pruned. Keep newest verified even outside policy. Unknown files and
 * changed/failed receipts are never removed. Exact identity is checked again
 * under the cooperative archive maintenance lock immediately before unlink. */
async function pruneOwnedArchives(db, paths, day) {
  const reference = periods(day),
    seen = { daily: new Set(), weekly: new Set(), monthly: new Set() };
  let first = true;
  const rows = db
    .prepare(
      "SELECT day,archive,proof FROM live_daily_backup WHERE stage='verified' ORDER BY day DESC LIMIT ?",
    )
    .all(maxJournalDays);
  for (const row of rows) {
    const at = parseRecoveryArchiveName(String(row.archive).slice(0, -4));
    if (
      at === null ||
      row.archive !== formatRecoveryArchiveName(at) + ".enc" ||
      dailyBackupWindow(at, paths.timeZone).day !== row.day ||
      row.day > day
    )
      continue;
    const path = join(paths.archives, row.archive),
      before = await absent(path);
    if (!privateRegular(before) || fingerprint(before) !== row.proof) continue;
    const observed = periods(row.day);
    let keep = first;
    first = false;
    for (const key of ["daily", "weekly", "monthly"]) {
      const age = reference[key] - observed[key];
      if (
        age >= 0 &&
        age < paths.retention[key] &&
        !seen[key].has(observed[key])
      ) {
        seen[key].add(observed[key]);
        keep = true;
      }
    }
    if (keep) continue;
    await withDatabaseMaintenance(path, async (locked) => {
      if (locked !== path) return;
      const current = await absent(path);
      if (!privateRegular(current) || fingerprint(current) !== row.proof)
        return;
      await unlink(path);
      db.prepare(
        "UPDATE live_daily_backup SET stage='pruned' WHERE day=? AND archive=? AND stage='verified'",
      ).run(row.day, row.archive);
    }).catch(() => {
      /* an unverified, busy or inaccessible archive stays protected */
    });
  }
}
async function ensureCapacity(directory) {
  let n = 0;
  const d = await opendir(directory);
  for await (const ignored of d) {
    void ignored;
    if (++n >= maxArchiveEntries) throw Error("LIVE_BACKUP_CAPACITY");
  }
}
/** Runs under the verified startup lease's independent online snapshot lane.
 * Only dedicated private operator paths are accepted. Daily intent persists
 * before work, and recovery of a previously published archive always
 * authenticates its contents before crediting success. No raw file copies,
 * network traffic or restore action occurs here. Retention removes only unchanged verified journal-owned archives. */
export async function runLiveDailyBackupUnderLease(database, options) {
  const paths = await validateLiveBackupConfiguration(database, options);
  const now = options.now ?? Date.now();
  const { day, due } = dailyBackupWindow(now, paths.timeZone);
  const db = await journalDatabase(paths.journal);
  try {
    await transaction(db, async () => {
      db.prepare("INSERT OR IGNORE INTO live_backup_config VALUES(1,?,?)").run(
        paths.timeZone,
        now,
      );
      if (
        db.prepare("SELECT zone FROM live_backup_config WHERE id=1").get()
          .zone !== paths.timeZone
      )
        throw failure();
      const last = db
        .prepare("SELECT MAX(day) AS day FROM live_daily_backup")
        .get().day;
      if (
        !due ||
        (last && last > day) ||
        db.prepare("SELECT 1 FROM live_daily_backup WHERE day=?").get(day)
      )
        return;
      const archive = formatRecoveryArchiveName(now) + ".enc";
      if (await absent(join(paths.archives, archive))) throw failure();
      db.prepare(
        "INSERT INTO live_daily_backup VALUES(?,?,0,'pending',NULL,NULL,NULL)",
      ).run(day, archive);
      db.prepare(
        "DELETE FROM live_daily_backup WHERE day IN(SELECT day FROM live_daily_backup ORDER BY day DESC LIMIT -1 OFFSET ?)",
      ).run(maxJournalDays);
    });
    if (due)
      await transaction(db, async () => {
        const row = db
          .prepare("SELECT * FROM live_daily_backup WHERE day=?")
          .get(day);
        if (
          !row ||
          row.stage === "verified" ||
          row.attempts >= maxAttempts ||
          db.prepare("SELECT MAX(day) AS day FROM live_daily_backup").get()
            .day !== day
        )
          return;
        const at = parseRecoveryArchiveName(String(row.archive).slice(0, -4));
        if (
          at === null ||
          row.archive !== formatRecoveryArchiveName(at) + ".enc"
        )
          throw failure();
        const path = join(paths.archives, row.archive);
        try {
          if (!(await absent(path))) {
            await ensureCapacity(paths.archives);
            const created = await createSealedRecoveryArchiveUnderLease(
              database,
              paths.archives,
              paths.scratch,
              at,
              options.loadArchiveKey,
            );
            if (created !== row.archive) throw failure();
          }
          const before = await absent(path);
          if (!privateRegular(before)) throw failure();
          await preflightSealedRecoveryArchive(
            paths.archives,
            row.archive,
            paths.scratch,
            options.loadArchiveKey,
            options.loadVault,
          );
          const after = await absent(path);
          if (
            !privateRegular(after) ||
            fingerprint(before) !== fingerprint(after)
          )
            throw failure();
          db.prepare(
            "UPDATE live_daily_backup SET attempts=attempts+1,stage='verified',attempted_at=?,verified_at=?,proof=? WHERE day=?",
          ).run(now, options.now ?? Date.now(), fingerprint(after), day);
          await pruneOwnedArchives(db, paths, day).catch(() => {
            /* verified backup remains intact; retention best effort */
          });
        } catch {
          db.prepare(
            "UPDATE live_daily_backup SET attempts=attempts+1,stage='failed',attempted_at=? WHERE day=?",
          ).run(now, day);
        }
      });
    return await report(db, paths, now, day, options);
  } finally {
    db.close();
  }
}
