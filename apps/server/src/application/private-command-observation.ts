import type { acquireStartupDatabase } from "@arrpilot/database";
import { createPrivateRead } from "./private-arr-draft-inspection.js";
import { createVerifiedPrivateCommandStatusReader } from "./verified-arr-status.js";
import { privateCommandReceipt } from "./private-command-journal.js";
import {
  privateCommandStatusInput,
  commandEvidenceEligibility,
  commandStatusUnknown,
  type CommandStatusOutput,
} from "./private-command-status.js";

type Ledger = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runArrCommandLedger"
>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
/** The command identity comes exclusively from the caller's own local receipt.
 * No caller-supplied native ID, no state transition or release of write hold. */
export function createPrivateCommandObservation(
  options: Parameters<typeof createPrivateRead>[0],
  ledger: Ledger,
) {
  const read = createPrivateRead(options);
  return async (
    actor: string,
    input: unknown,
    permission: Permission,
  ): Promise<CommandStatusOutput | null> => {
    const parsed = privateCommandStatusInput.safeParse(input);
    if (!parsed.success || permission.signal.aborted) return null;
    const query = parsed.data;
    const receipt = async () => {
      const result = await ledger.runArrCommandLedger(actor, "read", {
        sourceId: query.source,
        operationId: query.operationId,
      });
      if (result.state !== "visible") return null;
      const value = privateCommandReceipt.safeParse(result.receipt);
      return value.success &&
        value.data.sourceId === query.source &&
        value.data.operationId === query.operationId
        ? value.data
        : null;
    };
    try {
      if (!(await permission.stillSignedIn())) return null;
      const observation = await read(
        actor,
        query.source,
        permission,
        async (options, target, permit) => {
          if (!(await permit.canContinue())) return null;
          const item = await receipt();
          if (!item) return null;
          const reason = commandEvidenceEligibility(item);
          if (reason) return commandStatusUnknown(query, reason);
          const value = await createVerifiedPrivateCommandStatusReader(options)(
            target,
            item,
            permit,
          );
          const current = await receipt();
          if (
            !current ||
            JSON.stringify(current) !== JSON.stringify(item) ||
            !(await permit.canContinue())
          )
            return null;
          return (
            value ?? commandStatusUnknown(query, "native-command-unverified")
          );
        },
      );
      if (
        observation.state !== "available" ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return null;
      return observation.value;
    } catch {
      return null;
    }
  };
}
