import { expect, test } from "vitest";
import { readProductionLiveBackupDeclaration as read } from "./production-live-backup-declaration.js";
const env = {
  ARRPILOT_PRODUCTION_LIVE_BACKUP: "1",
  ARRPILOT_DATA_PATH: "/app/data",
  ARRPILOT_BACKUP_PATH: "/app/backups",
  ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: "/app/backups/daily",
  ARRPILOT_LIVE_BACKUP_JOURNAL_FILE: "/app/backups/journal/daily.sqlite",
  ARRPILOT_LIVE_BACKUP_SCRATCH_DIR: "/run/arrpilot-live-backup",
  ARRPILOT_LIVE_BACKUP_KEY_FILE: "/run/arrpilot-backup-key/key",
};
test("disabled by default; exact opt-in owns separate paths and bounded retention", () => {
  expect(read({})).toEqual({ enabled: false });
  expect(read({ ARRPILOT_PRODUCTION_LIVE_BACKUP: "0" })).toEqual({
    enabled: false,
  });
  expect(read(env)).toEqual({
    enabled: true,
    archives: env.ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR,
    journal: env.ARRPILOT_LIVE_BACKUP_JOURNAL_FILE,
    scratch: env.ARRPILOT_LIVE_BACKUP_SCRATCH_DIR,
    keyFile: env.ARRPILOT_LIVE_BACKUP_KEY_FILE,
    retention: { daily: 7, weekly: 4, monthly: 6 },
  });
  expect(
    read({
      ...env,
      ARRPILOT_LIVE_BACKUP_KEEP_DAILY: "30",
      ARRPILOT_LIVE_BACKUP_KEEP_WEEKLY: "12",
      ARRPILOT_LIVE_BACKUP_KEEP_MONTHLY: "1",
    }),
  ).toMatchObject({ retention: { daily: 30, weekly: 12, monthly: 1 } });
});
test.each([
  { ...env, ARRPILOT_PRODUCTION_LIVE_BACKUP: "0" },
  { ...env, ARRPILOT_PRODUCTION_LIVE_BACKUP: undefined },
  { ...env, ARRPILOT_PRODUCTION_LIVE_BACKUP: "true" },
  { ...env, ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: undefined },
  { ...env, ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: "/app/backups" },
  { ...env, ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: "/app/backups/journal/daily" },
  { ...env, ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: "/app/backups/../data" },
  { ...env, ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: "/app/backups-other/daily" },
  { ...env, ARRPILOT_LIVE_BACKUP_JOURNAL_FILE: "/app/backups/daily.sqlite" },
  { ...env, ARRPILOT_LIVE_BACKUP_SCRATCH_DIR: "/app/backups/private" },
  { ...env, ARRPILOT_LIVE_BACKUP_SCRATCH_DIR: "/app" },
  { ...env, ARRPILOT_LIVE_BACKUP_KEY_FILE: "/run/arrpilot-live-backup/key" },
  { ...env, ARRPILOT_LIVE_BACKUP_KEY_FILE: "/app/data/key" },
  { ...env, ARRPILOT_SESSION_SECRET_FILE: env.ARRPILOT_LIVE_BACKUP_KEY_FILE },
  { ...env, ARRPILOT_METRICS_TOKEN_FILE: env.ARRPILOT_LIVE_BACKUP_KEY_FILE },
  { ...env, ARRPILOT_LIVE_BACKUP_KEEP_DAILY: "31" },
  { ...env, ARRPILOT_LIVE_BACKUP_KEEP_DAILY: "01" },
  { ...env, ARRPILOT_LIVE_BACKUP_KEEP_WEEKLY: "0" },
  { ...env, ARRPILOT_LIVE_BACKUP_KEEP_MONTHLY: "13" },
])(
  "rejects ambiguous declarations, overlapping paths and relaxed retention",
  (configuration) => {
    expect(read(configuration)).toBeNull();
  },
);
