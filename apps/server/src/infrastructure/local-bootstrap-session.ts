import { acquireStartupDatabase } from "@arrpilot/database";
import { createStartupAdministratorService } from "../application/initialize-administrator.js";
import { startLocalBootstrapEndpoint } from "../http/local-bootstrap-endpoint.js";

const maximumWindowMs = 15 * 60 * 1_000;

type ListenerOptions = NonNullable<
  Parameters<typeof startLocalBootstrapEndpoint>[0]
>;

type SessionClock = Readonly<{
  now: () => number;
  schedule: (callback: () => void, delayMs: number) => () => void;
}>;

const systemClock: SessionClock = {
  now: Date.now,
  schedule(callback, delayMs) {
    const timer = setTimeout(callback, delayMs);
    timer.unref();
    return () => clearTimeout(timer);
  },
};

type SessionResult =
  | { kind: "unavailable" }
  | { kind: "not_pending" }
  | {
      kind: "listening";
      port: number;
      done: Promise<void>;
      close: () => Promise<void>;
    };

/** Internal opt-in session; it does not start or configure the primary server. */
export async function startLocalBootstrapSession(
  databaseFile: string,
  listenerOptions: ListenerOptions,
  clock: SessionClock = systemClock,
): Promise<SessionResult> {
  const lease = await acquireStartupDatabase(databaseFile);
  if (lease.status !== "verified") return { kind: "unavailable" };

  const service = createStartupAdministratorService(
    lease.hasPendingBootstrapProof,
    lease.commitFirstAdministrator,
  );
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const done = new Promise<void>((complete, fail) => {
    resolve = complete;
    reject = fail;
  });
  // Automatic shutdown has no awaiting caller. Keep the error observable via
  // done and close() without letting an unattended rejection escape.
  void done.catch(() => {});
  let listener: Awaited<ReturnType<typeof startLocalBootstrapEndpoint>>;
  let cancelTimer: (() => void) | undefined;
  let closing = false;

  const close = () => {
    if (!closing) {
      closing = true;
      service.stop();
      cancelTimer?.();
      void (async () => {
        try {
          await listener?.close();
        } finally {
          await lease.release();
        }
      })().then(resolve, () =>
        reject(new Error("Local setup shutdown failed")),
      );
    }
    return done;
  };

  try {
    const deadline = await lease.readPendingBootstrapDeadline();
    const startAt = clock.now();
    if (deadline === null || deadline <= startAt) {
      await close();
      return { kind: "not_pending" };
    }
    const endsAt = Math.min(deadline, startAt + maximumWindowMs);
    listener = await startLocalBootstrapEndpoint(
      listenerOptions,
      (input) => {
        if (closing || clock.now() >= endsAt) {
          return Promise.resolve({ kind: "unavailable" });
        }
        return service.initialize(input);
      },
      () => {
        void close();
      },
    );
    const remaining = endsAt - clock.now();
    if (!listener || remaining <= 0) {
      await close();
      return { kind: "not_pending" };
    }
    cancelTimer = clock.schedule(() => {
      void close();
    }, remaining);
    return { kind: "listening", port: listener.port, done, close };
  } catch {
    // Includes bind failures. Never retain the startup lease on such a path.
    await close().catch(() => {});
    return { kind: "unavailable" };
  }
}
