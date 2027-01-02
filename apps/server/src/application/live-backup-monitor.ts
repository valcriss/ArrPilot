import type { acquireStartupDatabase } from "@arrpilot/database";
import { startSchedulerLoop } from "./scheduled-search-loop.js";

type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Store = Pick<Lease, "runLiveDailyBackup" | "recordBackupNotifications">;
type Status = Awaited<ReturnType<Lease["runLiveDailyBackup"]>>;
type Config = Omit<
  Parameters<Lease["runLiveDailyBackup"]>[0],
  "verifyExistingArchive"
>;

export function unknownLiveBackupStatus(): Status {
  return {
    enabled: true,
    state: "unknown",
    archiveEvidence: "unknown",
    lastSuccessAtMs: null,
    lastAttemptAtMs: null,
    attemptsToday: 0,
    overdue: false,
  };
}

/** The caller must validate the private archive/scratch/journal locations,
 * independent key and installation settings before creating the monitor.
 * Backup admission, daily scheduling, retry bounds, publication and retention
 * remain exclusively in the durable SQLite backup implementation.
 * Stop and drain this monitor before releasing the startup lease. */
export function createLiveBackupMonitor(
  store: Store,
  config: Config,
  schedule: typeof startSchedulerLoop = startSchedulerLoop,
  now = Date.now,
) {
  let state = unknownLiveBackupStatus();
  let verifyExistingArchive = true;
  let keyVerificationFailedFor: number | null = null;
  const loop = schedule(async (signal) => {
    if (signal.aborted) return;
    try {
      const next = await store.runLiveDailyBackup({
        ...config,
        verifyExistingArchive,
      });
      if (
        verifyExistingArchive &&
        next.state === "failed" &&
        next.archiveEvidence === "unknown" &&
        next.lastSuccessAtMs !== null
      )
        keyVerificationFailedFor = next.lastSuccessAtMs;
      verifyExistingArchive = false;
      if (
        keyVerificationFailedFor !== null &&
        next.lastSuccessAtMs !== keyVerificationFailedFor
      )
        keyVerificationFailedFor = null;
      state =
        keyVerificationFailedFor !== null && next.archiveEvidence === "verified"
          ? { ...next, state: "failed", archiveEvidence: "unknown" }
          : next;
    } catch {
      // Historical success is not current archive proof. An exceptional read
      // does not silently clear the restart verification requirement.
      state = {
        enabled: true,
        state: "failed",
        archiveEvidence: "unknown",
        lastSuccessAtMs: state.lastSuccessAtMs,
        lastAttemptAtMs: now(),
        attemptsToday: state.attemptsToday,
        overdue: state.overdue,
      };
    }
    if (!signal.aborted) await store.recordBackupNotifications(state);
  }, 60000);
  return Object.freeze({
    read: (): Status => ({ ...state }),
    close: loop.close,
    snapshot: loop.snapshot,
  });
}
