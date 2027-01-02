import {
  nativeCommandAccess,
  type NativeCommandAuthority,
} from "./native-command-access.js";
import { z } from "zod";
import type { createTargetedSearchExecution } from "./active-arr-targeted-search-execution.js";
import type { createPrivateCommandObservation } from "./private-command-observation.js";
import { privateCommandReceipt } from "./private-command-journal.js";
import {
  privateCommandStatusInput,
  privateCommandStatusOutput,
} from "./private-command-status.js";

type Options = Pick<
  Parameters<typeof createTargetedSearchExecution>[0],
  "approval" | "store" | "openEnvelope"
> & {
  observe: ReturnType<typeof createPrivateCommandObservation>;
};
type Permission = {
  signal: AbortSignal;
  productionCommandAuthority?: NativeCommandAuthority;
  stillSignedIn: () => Promise<boolean>;
};
const terminalStatus = z.enum(["completed", "failed", "aborted", "cancelled"]);
export const privateCommandReconciliationOutput = z.discriminatedUnion(
  "state",
  [
    z.strictObject({
      state: z.literal("reconciled"),
      receipt: privateCommandReceipt,
    }),
    z.strictObject({
      state: z.literal("not-reconciled"),
      reason: z.enum(["not-verified", "not-terminal", "held"]),
    }),
  ],
);
/** A separate explicit local ledger operation. The caller must enforce Web
 * MFA session/CSRF or the independently consented targeted-search scope.
 * Only the recorded native identity is read; no native write is sent. */
export function createPrivateCommandReconciliation({
  approval,
  store,
  openEnvelope,
  observe,
}: Options) {
  return async (actor: string, raw: unknown, permission: Permission) => {
    const denied = { state: "not-reconciled", reason: "not-verified" } as const;
    const query = privateCommandStatusInput.safeParse(raw);
    if (!query.success || permission.signal.aborted) return denied;
    const native = permission.productionCommandAuthority,
      access = nativeCommandAccess(store, native),
      proof = access?.identity;
    if (
      native !== undefined &&
      (!proof ||
        proof.actor !== actor ||
        proof.source !== query.data.source ||
        proof.operation !== "targeted-search" ||
        !access.hasLedger ||
        !access.hasBinding ||
        (access.context !== null && access.context.stage !== "receipt") ||
        (access.releaseGroupContext !== null &&
          access.releaseGroupContext.stage !== "receipt"))
    )
      return denied;
    const call = (action: "read" | "reconcile-targeted", candidate: unknown) =>
      access
        ? access.ledger(actor, action, candidate)
        : store.runArrCommandLedger(actor, action, candidate);
    const pin = approval.find(query.data.source);
    if (!pin) return denied;
    const digest = Buffer.from(pin.keySha256, "hex");
    const allowed = async () =>
      !permission.signal.aborted &&
      (await permission.stillSignedIn()) &&
      !permission.signal.aborted;
    const binding = () =>
      access
        ? access.binding(
            actor,
            query.data.source,
            pin.baseUrl,
            pin.address,
            digest,
            "targeted-search",
            openEnvelope,
          )
        : store.readActiveArrWriteBinding(
            actor,
            query.data.source,
            pin.baseUrl,
            pin.address,
            digest,
            openEnvelope,
          );
    const read = async () => {
      const row = await call("read", {
        sourceId: query.data.source,
        operationId: query.data.operationId,
      });
      if (row.state !== "visible") return null;
      const receipt = privateCommandReceipt.safeParse(row.receipt);
      return receipt.success &&
        receipt.data.sourceId === query.data.source &&
        receipt.data.operationId === query.data.operationId &&
        receipt.data.sourceBinding === "current-activation" &&
        receipt.data.operation === "targeted-search" &&
        (!native || receipt.data.channel === "mcp") &&
        receipt.data.state === "accepted" &&
        receipt.data.nativeCommandId !== null &&
        receipt.data.dispatchAdmittedAt !== null
        ? receipt.data
        : null;
    };
    try {
      if (!(await allowed())) return denied;
      const initialBinding = await binding();
      if (!initialBinding || !(await allowed())) return denied;
      const first = await read();
      if (!first || !(await allowed())) return denied;
      // A repeated request returns the already durable evidence; it never
      // replaces it, sends a command or touches the acceptance event.
      if (first.reconciliation)
        return { state: "reconciled", receipt: first } as const;
      const observed = privateCommandStatusOutput.safeParse(
        await observe(actor, query.data, permission),
      );
      if (
        !observed.success ||
        observed.data.state !== "observed" ||
        observed.data.source !== query.data.source ||
        observed.data.operationId !== query.data.operationId ||
        observed.data.nativeCommandId !== first.nativeCommandId ||
        !(await allowed())
      )
        return denied;
      const status = terminalStatus.safeParse(observed.data.status);
      if (!status.success)
        return { state: "not-reconciled", reason: "not-terminal" } as const;
      const current = await read(),
        currentBinding = await binding();
      if (
        !current ||
        !currentBinding ||
        currentBinding.revision !== initialBinding.revision ||
        currentBinding.writeEpoch !== initialBinding.writeEpoch ||
        JSON.stringify(current) !== JSON.stringify(first) ||
        !(await allowed())
      )
        return denied;
      const r = await call("reconcile-targeted", {
        sourceId: query.data.source,
        operationId: query.data.operationId,
        writeEpoch: currentBinding.writeEpoch,
        nativeCommandId: observed.data.nativeCommandId,
        receiptUpdatedAtMs: Date.parse(first.updatedAt),
        queuedAtMs: Date.parse(observed.data.queuedAt),
        observedAtMs: Date.parse(observed.data.observedAt),
        terminalStatus: status.data,
      });
      if (!(await allowed())) return denied;
      if (r.state === "held")
        return { state: "not-reconciled", reason: "held" } as const;
      if (r.state !== "recorded" && r.state !== "replayed") return denied;
      const result = privateCommandReceipt.safeParse(r.receipt);
      if (
        !result.success ||
        !result.data.reconciliation ||
        result.data.operationId !== first.operationId ||
        result.data.sourceId !== first.sourceId ||
        result.data.sourceBinding !== "current-activation" ||
        result.data.state !== "accepted" ||
        result.data.operation !== "targeted-search" ||
        result.data.nativeCommandId !== first.nativeCommandId ||
        result.data.updatedAt !== first.updatedAt ||
        JSON.stringify(result.data.target) !== JSON.stringify(first.target)
      )
        return denied;
      return { state: "reconciled", receipt: result.data } as const;
    } catch {
      return denied;
    } finally {
      digest.fill(0);
    }
  };
}
