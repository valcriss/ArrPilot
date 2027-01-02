import { expect, test, vi } from "vitest";
import {
  createLiveBackupMonitor,
  unknownLiveBackupStatus,
} from "./live-backup-monitor.js";
import type { startSchedulerLoop } from "./scheduled-search-loop.js";

const config = {
  archives: "/fixture/archives",
  scratch: "/fixture/scratch",
  journal: "/fixture/journal.sqlite",
  timeZone: "Europe/Paris",
  retention: { daily: 7, weekly: 4, monthly: 6 },
  loadArchiveKey: () => {
    throw Error("No key is used by this fixture");
  },
  loadVault: () => {
    throw Error("No vault is used by this fixture");
  },
};
type Status = ReturnType<typeof unknownLiveBackupStatus>;
const good = (stamp: number): Status => ({
  enabled: true,
  state: "verified",
  archiveEvidence: "verified",
  lastSuccessAtMs: stamp,
  lastAttemptAtMs: stamp,
  attemptsToday: 1,
  overdue: false,
});
function fixture() {
  let cycle!: Parameters<typeof startSchedulerLoop>[0];
  const close = vi.fn(async () => {});
  const snapshot = vi.fn(() => ({
    installed: true,
    running: false,
    lastStartedAtMs: null,
    lastFinishedAtMs: null,
    lastDurationMs: null,
    lastOutcome: null,
    nextDueAtMs: null,
  }));
  const schedule = vi.fn<typeof startSchedulerLoop>((callback) => {
    cycle = callback;
    return { available: () => true, close, snapshot };
  });
  const store = {
    runLiveDailyBackup:
      vi.fn<
        Parameters<typeof createLiveBackupMonitor>[0]["runLiveDailyBackup"]
      >(),
    recordBackupNotifications: vi
      .fn<
        Parameters<
          typeof createLiveBackupMonitor
        >[0]["recordBackupNotifications"]
      >()
      .mockResolvedValue(true),
  };
  const monitor = createLiveBackupMonitor(
    store,
    config,
    schedule,
    () => 1800000000000,
  );
  return {
    store,
    monitor,
    schedule,
    close,
    snapshot,
    run: (signal = new AbortController().signal) => cycle(signal),
  };
}
test("monitor retains the existing interval, independent proof and durable store authority", async () => {
  const { store, monitor, schedule, close, run } = fixture();
  expect(monitor.read()).toEqual(unknownLiveBackupStatus());
  expect(schedule).toHaveBeenCalledWith(expect.any(Function), 60000);
  expect(store.runLiveDailyBackup).not.toHaveBeenCalled();
  store.runLiveDailyBackup
    .mockResolvedValueOnce(good(1000))
    .mockResolvedValueOnce(good(2000));
  await run();
  expect(store.runLiveDailyBackup).toHaveBeenNthCalledWith(1, {
    ...config,
    verifyExistingArchive: true,
  });
  expect(monitor.read()).toEqual(good(1000));
  await run();
  expect(store.runLiveDailyBackup).toHaveBeenNthCalledWith(2, {
    ...config,
    verifyExistingArchive: false,
  });
  expect(monitor.read()).toEqual(good(2000));
  expect(store.recordBackupNotifications).toHaveBeenLastCalledWith(good(2000));
  const detached = monitor.read();
  expect(detached).not.toBe(monitor.read());
  await monitor.close();
  expect(close).toHaveBeenCalledOnce();
});
test("failed restart archive authentication does not become verified from historical presence alone", async () => {
  const { store, monitor, run } = fixture();
  const failure: Status = {
    ...good(1000),
    state: "failed",
    archiveEvidence: "unknown",
  };
  store.runLiveDailyBackup
    .mockResolvedValueOnce(failure)
    .mockResolvedValueOnce(good(1000))
    .mockResolvedValueOnce(good(2000));
  await run();
  expect(monitor.read()).toEqual(failure);
  await run();
  expect(monitor.read()).toEqual(failure);
  expect(store.recordBackupNotifications).toHaveBeenLastCalledWith(failure);
  await run();
  expect(monitor.read()).toEqual(good(2000));
});
test("an exception preserves historical success and abort stops new work and notifications", async () => {
  const { store, monitor, run } = fixture();
  store.runLiveDailyBackup
    .mockRejectedValueOnce(Error("fixture read failure"))
    .mockResolvedValueOnce(good(1000))
    .mockRejectedValueOnce(Error("fixture read failure"));
  await run();
  expect(monitor.read()).toMatchObject({
    state: "failed",
    archiveEvidence: "unknown",
    lastSuccessAtMs: null,
    lastAttemptAtMs: 1800000000000,
  });
  await run();
  expect(store.runLiveDailyBackup).toHaveBeenNthCalledWith(2, {
    ...config,
    verifyExistingArchive: true,
  });
  await run();
  expect(monitor.read()).toMatchObject({
    state: "failed",
    archiveEvidence: "unknown",
    lastSuccessAtMs: 1000,
    attemptsToday: 1,
  });
  const controller = new AbortController();
  controller.abort();
  await run(controller.signal);
  expect(store.runLiveDailyBackup).toHaveBeenCalledTimes(3);
  const midFlight = new AbortController();
  store.runLiveDailyBackup.mockImplementationOnce(async () => {
    midFlight.abort();
    return good(3000);
  });
  await run(midFlight.signal);
  expect(store.runLiveDailyBackup).toHaveBeenCalledTimes(4);
  expect(store.recordBackupNotifications).toHaveBeenCalledTimes(3);
});
