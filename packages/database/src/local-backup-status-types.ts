export type LocalBackupStatus = Readonly<{
  enabled: true;
  state: "unknown" | "pending" | "failed" | "verified" | "missing-or-changed";
  archiveEvidence: "unknown" | "verified" | "missing-or-changed";
  lastSuccessAtMs: number | null;
  lastAttemptAtMs: number | null;
  attemptsToday: number;
  overdue: boolean;
}>;
