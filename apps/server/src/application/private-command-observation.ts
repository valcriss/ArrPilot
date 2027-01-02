import {
  nativeCommandAccess,
  type NativeCommandAuthority,
  type NativeCommandStore,
} from "./native-command-access.js";
import type { ReleaseEvidenceFingerprints } from "./private-release-evidence-fingerprint.js";
import {
  projectReleaseLifecycleHistory,
  projectReleaseLifecycleQueue,
} from "./private-release-lifecycle.js";
import {
  projectReleaseEvidenceObservation,
  type ObservedReleaseTransfer,
} from "./private-release-evidence-observation.js";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { createPrivateRead } from "./private-arr-draft-inspection.js";
import {
  createVerifiedPrivateCommandStatusReader,
  createVerifiedPrivateHistoryReader,
  createVerifiedPrivateReleaseTargetReader,
  createVerifiedPrivateQueueReader,
  createVerifiedPrivateCurrentFileReader,
  createVerifiedReleaseTransferHistoryReader,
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
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      "runProductionNativeCommandLedger"
    >
  > &
  NativeCommandStore;
type Permission = {
  signal: AbortSignal;
  productionCommandAuthority?: NativeCommandAuthority;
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
    const native = permission.productionCommandAuthority,
      access = nativeCommandAccess(ledger, native),
      binding = access?.identity;
    if (
      native !== undefined &&
      (!binding ||
        binding.actor !== actor ||
        binding.source !== query.source ||
        !access.hasLedger ||
        (access.context !== null && access.context.stage !== "receipt") ||
        (access.releaseGroupContext !== null &&
          access.releaseGroupContext.stage !== "receipt"))
    )
      return null;
    const call = (
      action: "read" | "read-release-evidence",
      candidate: { sourceId: string; operationId: string },
    ) =>
      access
        ? access.ledger(actor, action, candidate)
        : ledger.runArrCommandLedger(actor, action, candidate);

    const receipt = async () => {
      const result = await call("read", {
        sourceId: query.source,
        operationId: query.operationId,
      });
      if (result.state !== "visible") return null;
      const value = privateCommandReceipt.safeParse(result.receipt);
      return value.success &&
        value.data.sourceId === query.source &&
        value.data.operationId === query.operationId &&
        (!binding ||
          (value.data.operation === binding.operation &&
            value.data.channel === "mcp"))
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
              const evidence = await call("read-release-evidence", {
                sourceId: query.source,
                operationId: query.operationId,
              });
              if (evidence.state === "release-evidence") {
                const context = {
                  actor,
                  source: query.source,
                  activationId: evidence.activationId,
                  operationId: query.operationId,
                  target: exact,
                };
                const evidenceOptions = {
                  fingerprints,
                  stored: evidence.fingerprint,
                  context,
                  windowStart: value.windowStart,
                };
                let selected: ObservedReleaseTransfer | null = null;
                const releaseEvidence = projectReleaseEvidenceObservation({
                  ...evidenceOptions,
                  history,
                  raw: rawHistory,
                  onUniqueTransfer: (transfer) => {
                    selected = transfer;
                  },
                });
                value = {
                  ...value,
                  releaseEvidence,
                  lifecycle: { state: "unverified" },
                };
                const transfer = selected as ObservedReleaseTransfer | null;
                if (transfer) {
                  if (
                    !(await stillOwnReceipt()) ||
                    !(await permit.canContinue())
                  )
                    return null;
                  let rawQueue: unknown;
                  const queue = await createVerifiedPrivateQueueReader(options)(
                    target,
                    permit,
                    1,
                    nativeId,
                    undefined,
                    (raw) => {
                      rawQueue = raw;
                    },
                  );
                  if (
                    !(await stillOwnReceipt()) ||
                    !(await permit.canContinue())
                  )
                    return null;
                  let repeated: ObservedReleaseTransfer | null = null;
                  const related =
                    await createVerifiedReleaseTransferHistoryReader(options)(
                      target,
                      permit,
                      transfer,
                      (raw, history) => {
                        projectReleaseEvidenceObservation({
                          ...evidenceOptions,
                          raw,
                          history,
                          onUniqueTransfer: (identity) => {
                            repeated = identity;
                          },
                        });
                      },
                    );
                  if (
                    !(await stillOwnReceipt()) ||
                    !(await permit.canContinue())
                  )
                    return null;
                  const relatedContext = projectReleaseLifecycleHistory(
                    transfer,
                    repeated,
                    related,
                  );
                  // The transfer might have changed while reading queue. No
                  // lifecycle claim when the exact anchor fails re-verification.
                  if (relatedContext.state === "observed") {
                    const file = await createVerifiedPrivateCurrentFileReader(
                      options,
                    )(target, permit, exact);
                    if (
                      !(await stillOwnReceipt()) ||
                      !(await permit.canContinue())
                    )
                      return null;
                    if (
                      !(await readTarget(target, permit, exact)) ||
                      !(await permit.canContinue())
                    )
                      return commandStatusUnknown(
                        query,
                        "native-history-unverified",
                      );
                    value = {
                      ...value,
                      lifecycle: {
                        state: "observed",
                        basis: "reported-transfer-and-target-not-receipt",
                        queue: projectReleaseLifecycleQueue(
                          transfer,
                          rawQueue,
                          queue,
                        ),
                        history: relatedContext,
                        targetFile:
                          file.state === "observed"
                            ? "native-record-verified"
                            : file.state === "none"
                              ? "none-declared"
                              : file.state === "shared"
                                ? "shared"
                                : "unverified",
                        diskFileVerified: false,
                      },
                    };
                  }
                }
              } else
                value = {
                  ...value,
                  releaseEvidence: { state: "unavailable" },
                  lifecycle: { state: "unverified" },
                };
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
