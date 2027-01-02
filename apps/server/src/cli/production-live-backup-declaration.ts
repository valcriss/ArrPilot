import { posix } from "node:path";

type Env = Readonly<Record<string, string | undefined>>;
const fields = [
  "ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR",
  "ARRPILOT_LIVE_BACKUP_SCRATCH_DIR",
  "ARRPILOT_LIVE_BACKUP_JOURNAL_FILE",
  "ARRPILOT_LIVE_BACKUP_KEY_FILE",
  "ARRPILOT_LIVE_BACKUP_KEEP_DAILY",
  "ARRPILOT_LIVE_BACKUP_KEEP_WEEKLY",
  "ARRPILOT_LIVE_BACKUP_KEEP_MONTHLY",
] as const;
function canonical(path: string | undefined): path is string {
  return (
    typeof path === "string" &&
    path.length <= 4096 &&
    path !== "/" &&
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.endsWith("/") &&
    path === path.trim() &&
    Array.from(path).every(
      (ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127,
    ) &&
    posix.normalize(path) === path
  );
}
const inside = (parent: string, child: string) =>
  parent === child || child.startsWith(parent + "/");
const separate = (a: string, b: string) => !inside(a, b) && !inside(b, a);
function retention(
  value: string | undefined,
  defaultValue: number,
  max: number,
) {
  if (value === undefined) return defaultValue;
  if (!/^[1-9][0-9]?$/u.test(value)) return null;
  const n = Number(value);
  return n <= max ? n : null;
}

/** Pure declaration, not filesystem or archive admission. No secrets read,
 * directory creation, scheduler or readiness claim. A production backup
 * must use a dedicated archive and journal subtree of the known backup
 * volume, a scratch path outside persisted volumes (tmpfs verified later),
 * and a separate private key file. */
export function readProductionLiveBackupDeclaration(env: Env) {
  const flag = env.ARRPILOT_PRODUCTION_LIVE_BACKUP;
  if (flag === undefined || flag === "0")
    return fields.some((name) => env[name] !== undefined)
      ? null
      : ({ enabled: false } as const);
  if (flag !== "1") return null;
  const archives = env.ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR,
    scratch = env.ARRPILOT_LIVE_BACKUP_SCRATCH_DIR,
    journal = env.ARRPILOT_LIVE_BACKUP_JOURNAL_FILE,
    keyFile = env.ARRPILOT_LIVE_BACKUP_KEY_FILE,
    data = env.ARRPILOT_DATA_PATH,
    backup = env.ARRPILOT_BACKUP_PATH;
  if (
    !canonical(archives) ||
    !canonical(scratch) ||
    !canonical(journal) ||
    !canonical(keyFile) ||
    !canonical(data) ||
    !canonical(backup) ||
    !separate(data, backup)
  )
    return null;
  const journalDir = posix.dirname(journal);
  if (
    archives === backup ||
    journalDir === backup ||
    !inside(backup, archives) ||
    !inside(backup, journalDir) ||
    !separate(archives, journalDir) ||
    !separate(scratch, data) ||
    !separate(scratch, backup) ||
    !separate(keyFile, data) ||
    !separate(keyFile, backup) ||
    !separate(keyFile, scratch) ||
    [
      env.ARRPILOT_ENCRYPTION_KEY_FILE,
      env.ARRPILOT_SESSION_SECRET_FILE,
      env.ARRPILOT_METRICS_TOKEN_FILE,
      env.ARRPILOT_SOURCE_APPROVAL_FILE,
    ].includes(keyFile)
  )
    return null;
  const daily = retention(env.ARRPILOT_LIVE_BACKUP_KEEP_DAILY, 7, 30),
    weekly = retention(env.ARRPILOT_LIVE_BACKUP_KEEP_WEEKLY, 4, 12),
    monthly = retention(env.ARRPILOT_LIVE_BACKUP_KEEP_MONTHLY, 6, 12);
  if (daily === null || weekly === null || monthly === null) return null;
  return {
    enabled: true as const,
    archives,
    scratch,
    journal,
    keyFile,
    retention: { daily, weekly, monthly },
  };
}
