import {
  globalNotificationSummary,
  matchesNotificationEvents,
} from "./private-notifications.js";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { z } from "zod";
import type { startSchedulerLoop } from "./scheduled-search-loop.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readLocalSystemHealth"
>;
type JobSnapshot = ReturnType<
  ReturnType<typeof startSchedulerLoop>["snapshot"]
>;
type RuntimeOptions = {
  scheduler: () => JobSnapshot | undefined;
  collector: () => JobSnapshot | undefined;
  mcpAvailable: () => boolean;
  backup?: () => LocalBackupStatus | undefined;
};
type LocalBackupStatus = Awaited<
  ReturnType<
    Extract<
      Awaited<ReturnType<typeof acquireStartupDatabase>>,
      { status: "verified" }
    >["runLiveDailyBackup"]
  >
>;
const n = z.int().nonnegative(),
  time = z.int().positive();
const job = z.strictObject({
  installed: z.boolean(),
  running: z.boolean(),
  lastStartedAtMs: time.nullable(),
  lastFinishedAtMs: time.nullable(),
  lastDurationMs: n.nullable(),
  lastOutcome: z.enum(["callback-returned", "callback-threw"]).nullable(),
  nextDueAtMs: time.nullable(),
});
export const privateBackupStatusOutput = z.strictObject({
  enabled: z.literal(true),
  state: z.enum([
    "unknown",
    "pending",
    "failed",
    "verified",
    "missing-or-changed",
  ]),
  archiveEvidence: z.enum(["unknown", "verified", "missing-or-changed"]),
  lastSuccessAtMs: time.nullable(),
  lastAttemptAtMs: time.nullable(),
  attemptsToday: z.int().min(0).max(3),
  overdue: z.boolean(),
});
const dbOutput = z.strictObject({
  observedAtMs: time,
  database: z.strictObject({
    journalMode: z.enum(["wal", "other"]),
    allocatedBytes: n,
    reusableBytes: n,
    schemaMigrations: n,
  }),
  sources: z.strictObject({
    enabled: n,
    drafts: n,
    operational: n,
    degraded: n,
    unavailable: n,
    maintenance: n,
    unknown: n,
  }),
  scheduler: z.strictObject({
    enabledRules: n,
    suspendedRules: n,
    claimedRuns: n,
  }),
  activeAlerts: n,
  unresolvedCommands: n,
  notifications: globalNotificationSummary.optional(),
  notificationDelivery: z
    .strictObject({
      pending: n,
      reserved: n,
      dispatching: n,
      accepted: n,
      failed: n,
      unknown: n,
      cancelled: n,
    })
    .optional(),
});
export const privateSystemHealthOutput = z.strictObject({
  ...dbOutput.shape,
  process: z.strictObject({
    uptimeSeconds: n,
    rssBytes: n,
    heapUsedBytes: n,
    heapTotalBytes: n,
    nodeVersion: z.string().regex(/^\d+\.\d+\.\d+$/u),
  }),
  runtime: z.strictObject({
    scheduler: job.nullable(),
    collector: job.nullable(),
    mcpAvailable: z.boolean(),
    backupStatus: z.enum([
      "unknown",
      "pending",
      "failed",
      "verified",
      "missing-or-changed",
    ]),
    backup: privateBackupStatusOutput.optional(),
  }),
});
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
export function createPrivateSystemHealth(
  store: Store,
  runtime: RuntimeOptions,
) {
  // Projection is shared by the independently authorized Web and production
  // OAuth readers. It does not create or accept an authentication authority.
  function projectAuthorizedSnapshot(raw: unknown) {
    const snapshot = dbOutput.safeParse(raw);
    if (
      !snapshot.success ||
      snapshot.data.sources.enabled !==
        snapshot.data.sources.operational +
          snapshot.data.sources.degraded +
          snapshot.data.sources.unavailable +
          snapshot.data.sources.maintenance +
          snapshot.data.sources.unknown ||
      snapshot.data.database.reusableBytes >
        snapshot.data.database.allocatedBytes
    )
      return null;
    if (
      snapshot.data.notifications &&
      (!matchesNotificationEvents(
        snapshot.data.notifications.items,
        null,
        snapshot.data.observedAtMs,
      ) ||
        snapshot.data.notifications.unread > snapshot.data.notifications.count)
    )
      return null;
    const memory = process.memoryUsage();
    const backup = runtime.backup?.();
    const out = privateSystemHealthOutput.safeParse({
      ...snapshot.data,
      process: {
        uptimeSeconds: Math.floor(process.uptime()),
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal,
        nodeVersion: process.versions.node,
      },
      runtime: {
        scheduler: runtime.scheduler() ?? null,
        collector: runtime.collector() ?? null,
        mcpAvailable: runtime.mcpAvailable(),
        backupStatus: backup?.state ?? "unknown",
        ...(backup ? { backup } : {}),
      },
    });
    return out.success ? out.data : null;
  }
  async function readWithDigest(
    actor: string,
    digest: Uint8Array,
    p: Permission,
  ) {
    if (!(digest instanceof Uint8Array) || digest.length !== 32) return null;
    if (p.signal.aborted) {
      digest.fill(0);
      return null;
    }
    try {
      if (!(await p.stillSignedIn()) || p.signal.aborted) return null;
      const snapshot = await store.readLocalSystemHealth(actor, digest);
      if (p.signal.aborted || !(await p.stillSignedIn()) || p.signal.aborted)
        return null;
      return projectAuthorizedSnapshot(snapshot);
    } catch {
      return null;
    } finally {
      digest.fill(0);
    }
  }
  return Object.assign(
    async (actor: string, sessionToken: string, p: Permission) => {
      const digest = readWebSessionDigest(sessionToken);
      return digest ? readWithDigest(actor, digest, p) : null;
    },
    { readWithDigest, projectAuthorizedSnapshot },
  );
}
