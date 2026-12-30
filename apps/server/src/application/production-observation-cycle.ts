import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { TransferIncidentFingerprints } from "./private-transfer-incident-fingerprints.js";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createActiveArrHealthCollector } from "./active-arr-health-collector.js";
import { createActiveArrDownloadCollector } from "./active-arr-download-collector.js";
import { createActiveArrLibraryCollector } from "./active-arr-library-collector.js";
type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Options = Readonly<{
  store: Lease;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  transferFingerprints?: TransferIncidentFingerprints;
  ready: () => Promise<boolean>;
  now?: () => number;
}>;

/** Optional production-only, bounded stored observations. Each collector
 * revalidates the active pinned source and read authorization before each
 * request. No release/update lookup, webhook, native write or automatic retry.
 * All collectors share one serialized interval rather than overlapping pools. */
export function createProductionObservationCycle({
  store,
  approval,
  openEnvelope,
  transferFingerprints,
  ready,
  now = () => performance.now(),
}: Options) {
  const common = {
    store,
    approval,
    openEnvelope,
    productionPlainHttpRead: true as const,
  };
  const health = createActiveArrHealthCollector(common);
  const download = createActiveArrDownloadCollector({
    ...common,
    ...(transferFingerprints ? { transferFingerprints } : {}),
  });
  const library = createActiveArrLibraryCollector(common);
  let running = false,
    nextLibraryAt = 0;
  return async (signal: AbortSignal) => {
    if (running || signal.aborted) return;
    running = true;
    const mayContinue = async () =>
      !signal.aborted && (await ready()) && !signal.aborted;
    try {
      if (!(await mayContinue())) return;
      await store.maintainHealthRollups();
      if (!(await mayContinue())) return;
      await health(signal);
      if (!(await mayContinue())) return;
      await download(signal);
      if (!(await mayContinue()) || now() < nextLibraryAt) return;
      try {
        await library(signal);
      } finally {
        nextLibraryAt = now() + 60 * 60_000;
      }
    } finally {
      running = false;
    }
  };
}
