import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import {
  createVerifiedPrivateCommandStatusReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import { privateCommandReceipt } from "./private-command-journal.js";
import { privateCommandStatusOutput } from "./private-command-status.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "readSchedulerReceipt"
  | "listSchedulerReceipts"
  | "reconcileSchedulerReceipt"
  | "readActiveArrWriteBinding"
  | "readActiveArrWriteKey"
>;
/** Independent terminal observations, not command retry or transfer evidence.
 * Bounded cursor prevents one unavailable or long-running command from
 * starving the rest of the scheduler's accepted receipts. */
export function createSchedulerReconciliation({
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
  let after: string | null = null;
  async function one(id: string, outer: AbortSignal) {
    if (outer.aborted) return;
    const b = await store.readSchedulerReceipt(id);
    if (!b) return;
    const receipt = privateCommandReceipt.safeParse(b.receipt);
    if (
      !receipt.success ||
      receipt.data.operationId !== id ||
      receipt.data.channel !== "scheduler" ||
      receipt.data.schedulerRunId !== b.runId ||
      receipt.data.reconciliation ||
      receipt.data.state !== "accepted" ||
      receipt.data.nativeCommandId === null
    )
      return;
    const r = receipt.data,
      pin = approval.find(r.sourceId);
    if (!pin) return;
    const digest = Buffer.from(pin.keySha256, "hex"),
      signal = AbortSignal.any([outer, AbortSignal.timeout(10000)]);
    try {
      const getBinding = () =>
        store.readActiveArrWriteBinding(
          b.creatorId,
          r.sourceId,
          pin.baseUrl,
          pin.address,
          digest,
          openEnvelope,
        );
      const initial = await getBinding();
      if (
        !initial ||
        initial.id !== r.sourceId ||
        initial.writeEpoch !== b.writeEpoch
      )
        return;
      const guard = async () => {
        if (
          signal.aborted ||
          JSON.stringify(await store.readSchedulerReceipt(id)) !==
            JSON.stringify(b)
        )
          return false;
        const fresh = await getBinding();
        return (
          fresh?.revision === initial.revision &&
          fresh.writeEpoch === b.writeEpoch &&
          !signal.aborted
        );
      };
      if (!(await guard())) return;
      const observed = privateCommandStatusOutput.safeParse(
        await createVerifiedPrivateCommandStatusReader({
          admit: approval.admit,
          connect: connect ?? createLocalVerifiedArrChannel(),
          readKey: async (s, keySignal) =>
            s !== r.sourceId || keySignal.aborted || !(await guard())
              ? null
              : store.readActiveArrWriteKey(
                  b.creatorId,
                  s,
                  pin.baseUrl,
                  pin.address,
                  digest,
                  openEnvelope,
                  initial.revision,
                  b.writeEpoch,
                ),
        })(
          {
            kind: initial.kind === "radarr" ? "Radarr" : "Sonarr",
            instanceId: r.sourceId,
            storedBaseUrl: initial.baseUrl,
            addresses: [pin.address],
          },
          r,
          { signal, canContinue: guard },
        ),
      );
      if (
        !observed.success ||
        observed.data.state !== "observed" ||
        observed.data.source !== r.sourceId ||
        observed.data.operationId !== id ||
        observed.data.nativeCommandId !== r.nativeCommandId ||
        !(await guard())
      )
        return;
      const status = observed.data.status;
      if (
        status !== "completed" &&
        status !== "failed" &&
        status !== "aborted" &&
        status !== "cancelled"
      )
        return;
      await store.reconcileSchedulerReceipt({
        ruleId: b.ruleId,
        runId: b.runId,
        operationId: id,
        nativeCommandId: observed.data.nativeCommandId,
        receiptUpdatedAtMs: Date.parse(r.updatedAt),
        queuedAtMs: Date.parse(observed.data.queuedAt),
        observedAtMs: Date.parse(observed.data.observedAt),
        terminalStatus: status,
      });
    } finally {
      digest.fill(0);
    }
  }
  return async (outer: AbortSignal) => {
    if (outer.aborted) return;
    const ids = await store.listSchedulerReceipts(after);
    const signal = AbortSignal.any([outer, AbortSignal.timeout(30000)]);
    // At most four native status reads per cycle, then resume after the last.
    for (const id of ids.slice(0, 4)) {
      if (signal.aborted) return;
      after = id;
      try {
        await one(id, signal);
      } catch {
        /* unverified, leave original receipt untouched */
      }
    }
    if (ids.length <= 4) after = null;
  };
}
