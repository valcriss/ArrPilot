import type {
  acquireStartupDatabase,
  ScheduledDueRule,
  SchedulerHealthBinding,
  SchedulerObservation,
} from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import {
  createVerifiedArrStatus,
  createVerifiedSchedulerHealth,
  createVerifiedSchedulerStorage,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "readSchedulerHealthBinding"
  | "readActiveArrWriteBinding"
  | "readActiveArrWriteKey"
>;

/** Pinned native system/status with exact durable consent, activated version
 * and independently persisted maintenance windows. The worker's subsequent
 * profile, wanted and queue observations remain mandatory. No health callback
 * can authorize a different source or bypass current SQLite admission. */
export function createSchedulerHealthObserver({
  store,
  approval,
  openEnvelope,
  connect,
}: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
}) {
  return async (
    rule: ScheduledDueRule,
    outer: AbortSignal,
  ): Promise<SchedulerObservation | null> => {
    if (outer.aborted) return null;
    const signal = AbortSignal.any([outer, AbortSignal.timeout(10000)]);
    const result = (
      state: SchedulerObservation["state"],
    ): SchedulerObservation => ({
      sourceId: rule.sourceId,
      activationId: rule.activationId,
      observedAtMs: Date.now(),
      state,
    });
    const read = () => store.readSchedulerHealthBinding(rule.ruleId);
    const pin = approval.find(rule.sourceId);
    if (!pin) return result("unavailable");
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      const first = await read();
      if (
        !first ||
        first.ruleId !== rule.ruleId ||
        first.sourceId !== rule.sourceId ||
        first.activationId !== rule.activationId ||
        signal.aborted
      )
        return result("unavailable");
      const same = (
        fresh: SchedulerHealthBinding | null,
      ): fresh is SchedulerHealthBinding =>
        !!fresh &&
        fresh.ruleId === first.ruleId &&
        fresh.sourceId === first.sourceId &&
        fresh.activationId === first.activationId &&
        fresh.creatorId === first.creatorId &&
        fresh.writeEpoch === first.writeEpoch &&
        fresh.nativeVersion === first.nativeVersion;
      const bind = () =>
        store.readActiveArrWriteBinding(
          first.creatorId,
          first.sourceId,
          pin.baseUrl,
          pin.address,
          digest,
          openEnvelope,
        );
      const initial = await bind();
      if (
        !initial ||
        initial.id !== first.sourceId ||
        initial.writeEpoch !== first.writeEpoch
      )
        return result(first.maintenance ? "maintenance" : "unavailable");
      const guard = async () => {
        if (signal.aborted || !same(await read())) return false;
        const b = await bind();
        return (
          b?.revision === initial.revision &&
          b.writeEpoch === first.writeEpoch &&
          !signal.aborted
        );
      };
      // Keep native health collection available during maintenance, but never
      // return ready when either observation spans an active window.
      const options: Parameters<typeof createVerifiedArrStatus>[0] = {
        admit: approval.admit,
        connect: connect ?? createLocalVerifiedArrChannel(),
        readKey: async (id, keySignal) =>
          id !== first.sourceId || keySignal.aborted || !(await guard())
            ? null
            : store.readActiveArrWriteKey(
                first.creatorId,
                id,
                pin.baseUrl,
                pin.address,
                digest,
                openEnvelope,
                initial.revision,
                first.writeEpoch,
              ),
      };
      const target = {
        kind:
          initial.kind === "radarr" ? ("Radarr" as const) : ("Sonarr" as const),
        instanceId: first.sourceId,
        storedBaseUrl: initial.baseUrl,
        addresses: [pin.address],
      };
      const permit = { signal, canContinue: guard };
      const status = await createVerifiedArrStatus(options)(target, permit);
      // During maintenance, continue to observe native health but never
      // authorize an automated command. A missing/critical storage signal
      // is conservative rather than treated as free space.
      const nativeHealth = await createVerifiedSchedulerHealth(options)(
        target,
        permit,
      );
      const storage = await createVerifiedSchedulerStorage(options)(
        target,
        permit,
      );
      const final = await read();
      if (signal.aborted || !same(final) || !(await guard()))
        return result("unavailable");
      if (first.maintenance || final.maintenance) return result("maintenance");
      return result(
        status.state === "reachable" &&
          status.version === first.nativeVersion &&
          nativeHealth.state === "observed" &&
          storage.state === "observed"
          ? "ready"
          : "unavailable",
      );
    } catch {
      return result("unavailable");
    } finally {
      digest.fill(0);
    }
  };
}
