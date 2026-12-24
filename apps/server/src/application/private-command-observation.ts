import type { ReleaseEvidenceFingerprints } from "./private-release-evidence-fingerprint.js";
import { projectReleaseEvidenceObservation } from "./private-release-evidence-observation.js";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { createPrivateRead } from "./private-arr-draft-inspection.js";
import {
  createVerifiedPrivateCommandStatusReader,
  createVerifiedPrivateHistoryReader,
  createVerifiedPrivateReleaseTargetReader,
} from "./verified-arr-status.js";
import { privateCommandReceipt } from "./private-command-journal.js";
import {
  privateCommandStatusInput,
  commandEvidenceEligibility,
  commandStatusUnknown,
  releaseHistoryEligibility,
  projectPrivateReleaseHistoryContext,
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
  fingerprints?: ReleaseEvidenceFingerprints,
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
          const stillOwnReceipt = async () => {
            const current = await receipt();
            return (
              current !== null &&
              JSON.stringify(current) === JSON.stringify(item)
            );
          };
          let value: CommandStatusOutput | null;
          if (item.operation === "release-grab") {
            const reason = releaseHistoryEligibility(item);
            if (reason) return commandStatusUnknown(query, reason);
            const exact = item.target;
            const readTarget =
              createVerifiedPrivateReleaseTargetReader(options);
            if (
              !(await readTarget(target, permit, exact)) ||
              !(await permit.canContinue())
            )
              return commandStatusUnknown(query, "native-history-unverified");
            if (!(await stillOwnReceipt()) || !(await permit.canContinue()))
              return null;
            const nativeId =
              exact.kind === "film" ? exact.movieId : exact.seriesId;
            let rawHistory: unknown;
            const history = await createVerifiedPrivateHistoryReader(options)(
              target,
              permit,
              1,
              nativeId,
              undefined,
              (raw) => {
                rawHistory = raw;
              },
              exact.kind === "episode" ? exact.episodeId : undefined,
            );
            if (!(await permit.canContinue()) || !(await stillOwnReceipt()))
              return null;
            if (
              !(await readTarget(target, permit, exact)) ||
              !(await permit.canContinue())
            )
              return commandStatusUnknown(query, "native-history-unverified");
            value =
              projectPrivateReleaseHistoryContext(item, history) ??
              commandStatusUnknown(query, "native-history-unverified");
            if (fingerprints && value.state === "release-history-context") {
              if (!(await stillOwnReceipt()) || !(await permit.canContinue()))
                return null;
              const evidence = await ledger.runArrCommandLedger(
                actor,
                "read-release-evidence",
                { sourceId: query.source, operationId: query.operationId },
              );
              const releaseEvidence =
                evidence.state === "release-evidence"
                  ? projectReleaseEvidenceObservation({
                      fingerprints,
                      stored: evidence.fingerprint,
                      context: {
                        actor,
                        source: query.source,
                        activationId: evidence.activationId,
                        operationId: query.operationId,
                        target: exact,
                      },
                      history,
                      raw: rawHistory,
                      windowStart: value.windowStart,
                    })
                  : { state: "unavailable" as const };
              value = { ...value, releaseEvidence };
            }
          } else {
            const reason = commandEvidenceEligibility(item);
            if (reason) return commandStatusUnknown(query, reason);
            value = await createVerifiedPrivateCommandStatusReader(options)(
              target,
              item,
              permit,
            );
          }
          if (!(await stillOwnReceipt()) || !(await permit.canContinue()))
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
