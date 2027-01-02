import {
  productionNativeCommandBinding,
  productionNativeCommandStamp,
  type ProductionNativeCommandAuthority,
  type NativeCommandOperation,
  type acquireStartupDatabase,
} from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import { createTargetedSearchExecution } from "./active-arr-targeted-search-execution.js";
import { createActiveReleaseGrabExecution } from "./active-release-grab-execution.js";
import { createPrivateCommandObservation } from "./private-command-observation.js";
import { createPrivateCommandReconciliation } from "./private-command-reconciliation.js";
import { createProductionReleaseGrabReviewAuthority } from "./production-release-grab-review-authority.js";
import { completeEmptyNativeDuplicateEvidence } from "./private-release-grab-material.js";
import type { ReleaseEvidenceFingerprints } from "./private-release-evidence-fingerprint.js";
import { projectReleaseGrabOutput } from "./active-release-grab-workflow.js";
import {
  privateWantedOutput,
  matchesPrivateWantedPage,
} from "./private-arr-wanted.js";
import {
  privateReleasePageOutput,
  matchesPrivateReleasePage,
} from "./private-arr-release-search.js";
import {
  exactCommandReceipt,
  matchesProductionCommandTarget,
  targetedReview,
  targetedExecute,
  releaseReview,
  releaseExecute,
  targetedResult,
  type ProductionCommandAction,
} from "./production-native-command-contract.js";
import { privateCommandStatusInput } from "./private-command-status.js";

type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Cap = Readonly<{
  actor: string;
  authority: ProductionNativeCommandAuthority;
  signal: AbortSignal;
  stillAuthorized: () => Promise<boolean>;
}>;
export function createProductionNativeCommandService({
  store,
  approval,
  openEnvelope,
  fingerprints,
  readConnect,
  targetedConnect,
  releaseConnect,
}: {
  store: Lease;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  fingerprints: ReleaseEvidenceFingerprints;
  readConnect?: NonNullable<
    Parameters<typeof createPrivateArrDraftInspection>[0]["connect"]
  >;
  targetedConnect?: NonNullable<
    Parameters<typeof createTargetedSearchExecution>[0]["commandConnect"]
  >;
  releaseConnect?: NonNullable<
    Parameters<typeof createActiveReleaseGrabExecution>[0]["connect"]
  >;
}) {
  // Dedicated cache: consultative read tokens cannot mint these command reviews.
  // The opaque grant stamp is included in every review's exact selection scope.
  const options = {
    store,
    approval,
    openEnvelope,
    ...(readConnect ? { connect: readConnect } : {}),
  };
  const inspect = createPrivateArrDraftInspection(options, "private-web", {
    releaseGrabStaging: true,
  });
  const reviews = createProductionReleaseGrabReviewAuthority();
  const targetExecute = createTargetedSearchExecution({
    store,
    approval,
    openEnvelope,
    inspectWanted: inspect.inspectWanted,
    ...(targetedConnect ? { commandConnect: targetedConnect } : {}),
  });
  const grabExecute = createActiveReleaseGrabExecution({
    store,
    approval,
    openEnvelope,
    fingerprints,
    nativeQualified: () => true,
    ...(releaseConnect ? { connect: releaseConnect } : {}),
  });
  const observe = createPrivateCommandObservation(options, store, fingerprints);
  const reconcile = createPrivateCommandReconciliation({
    store,
    approval,
    openEnvelope,
    observe,
  });
  return async (
    cap: Cap,
    operation: NativeCommandOperation,
    action: ProductionCommandAction,
    raw: unknown,
  ) => {
    const binding = productionNativeCommandBinding(cap.authority),
      stamp = productionNativeCommandStamp(cap.authority);
    if (
      !binding ||
      !stamp ||
      binding.actor !== cap.actor ||
      binding.operation !== operation ||
      cap.signal.aborted
    )
      return null;
    const pin = approval.find(binding.source);
    if (
      !pin ||
      pin.allowPlainHttp === true ||
      !pin.baseUrl.startsWith("https://")
    )
      return null;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      const current = async () => {
        if (cap.signal.aborted || !(await cap.stillAuthorized())) return null;
        return store.readProductionNativeCommandBinding(
          cap.actor,
          binding.source,
          pin.baseUrl,
          pin.address,
          digest,
          cap.authority,
          operation,
          openEnvelope,
        );
      };
      const allowed = async () => {
        const live = await current();
        return (
          !!live &&
          live.revision === binding.revision &&
          live.activationId === binding.activationId &&
          live.writeEpoch === binding.writeEpoch &&
          !cap.signal.aborted &&
          (await cap.stillAuthorized())
        );
      };
      if (!(await allowed())) return null;
      const scope = "production-native-command:" + stamp;
      const permission = {
        signal: cap.signal,
        stillSignedIn: allowed,
        productionCommandAuthority: cap.authority,
        selectionScope: scope,
      };
      const readReceipt = async (operationId: string) => {
        const r = await store.runProductionNativeCommandLedger(
          cap.actor,
          "read",
          { sourceId: binding.source, operationId },
          cap.authority,
        );
        return r.state === "visible"
          ? exactCommandReceipt(
              r.receipt,
              operation,
              binding.source,
              operationId,
            )
          : null;
      };
      if (
        action === "receipt" ||
        action === "observe" ||
        action === "reconcile"
      ) {
        const q = privateCommandStatusInput.safeParse(raw);
        if (
          !q.success ||
          q.data.source !== binding.source ||
          !(await readReceipt(q.data.operationId))
        )
          return null;
        const result =
          action === "receipt"
            ? {
                state: "visible",
                receipt: await readReceipt(q.data.operationId),
              }
            : action === "observe" && operation === "release-grab"
              ? await observe(cap.actor, q.data, permission)
              : action === "reconcile" && operation === "targeted-search"
                ? await reconcile(cap.actor, q.data, permission)
                : null;
        return (await allowed()) ? result : null;
      }
      if (operation === "targeted-search") {
        const q =
          action === "review"
            ? targetedReview.safeParse(raw)
            : action === "execute"
              ? targetedExecute.safeParse(raw)
              : null;
        if (!q?.success || q.data.source !== binding.source) return null;
        const request = {
          source: q.data.source,
          mode: "missing" as const,
          monitored: true,
          page: q.data.page,
          triage: true as const,
          selection: [q.data.target],
        };
        if (action === "review") {
          const input = {
            ...request,
            targetedSearch: q.data.preparationRef
              ? {
                  stage: "confirm" as const,
                  preparationRef: q.data.preparationRef,
                }
              : { stage: "prepare" as const },
          };
          const output = privateWantedOutput.safeParse(
            await inspect.inspectWanted(cap.actor, input, {
              ...permission,
              planPreferences: true,
              planWriteEpoch: binding.writeEpoch,
            }),
          );
          return output.success &&
            matchesPrivateWantedPage(output.data, input) &&
            (await allowed())
            ? output.data
            : null;
        }
        const execution = targetedExecute.safeParse(raw);
        if (!execution.success) return null;
        const input = {
          ...request,
          targetedSearch: {
            stage: "confirm" as const,
            preparationRef: execution.data.preparationRef,
          },
        };
        const result = await targetExecute(
          cap.actor,
          scope,
          input,
          "mcp",
          permission,
        );
        if (!(await allowed())) return null;
        if (
          result.state === "journal-result" &&
          (result.result.state === "recorded" ||
            result.result.state === "replayed")
        ) {
          const receipt = exactCommandReceipt(
            result.result.receipt,
            operation,
            binding.source,
            execution.data.preparationRef,
          );
          if (
            receipt &&
            matchesProductionCommandTarget(
              receipt.target,
              execution.data.target,
            )
          )
            return targetedResult.parse({ state: "recorded", receipt });
        }
        return result.state === "not-submitted"
          ? { state: "not-submitted" }
          : {
              state: "needs-reconciliation",
              operationId: execution.data.preparationRef,
            };
      }
      if (action === "review") {
        const q = releaseReview.safeParse(raw);
        if (!q.success || q.data.source !== binding.source) return null;
        const input = q.data;
        const identity = input.sessionId
          ? {
              actor: cap.actor,
              scope,
              source: binding.source,
              sessionId: input.sessionId,
              target: input.target,
              epoch: binding.writeEpoch,
              activationId: binding.activationId,
            }
          : null;
        if (
          input.confirmPreparationRef &&
          (!identity ||
            !reviews.admitsConfirmation(identity, input.confirmPreparationRef))
        )
          return null;
        const output = privateReleasePageOutput.safeParse(
          await inspect.inspectReleases(cap.actor, input, permission),
        );
        if (
          !output.success ||
          !matchesPrivateReleasePage(output.data, input) ||
          !(await allowed())
        )
          return null;
        const page = output.data;
        if (
          page.status !== "busy" &&
          page.status !== "unavailable" &&
          identity
        ) {
          const p = page.preparation,
            c = page.confirmation;
          if (
            p?.status === "revalidated" &&
            (!page.rows.some((row) => row.rank === p.rank) ||
              !reviews.remember(
                identity,
                p.preparationRef,
                p.rank,
                p.expiresAt,
              ))
          )
            return null;
          if (c) {
            const e = c.duplicateEvidence,
              after =
                e.queue.state === "observed" && e.history.state === "observed"
                  ? Math.min(
                      Date.parse(e.queue.observedAt),
                      Date.parse(e.history.observedAt),
                    )
                  : NaN;
            const clear =
              c.status === "selection-recorded" &&
              (identity.target.kind === "film" ||
                e.historyFilter === "episode") &&
              completeEmptyNativeDuplicateEvidence(
                e,
                identity.target,
                after,
                Date.parse(c.confirmedAt),
              );
            if (!reviews.confirm(identity, c.preparationRef, c.rank, clear))
              return null;
          }
        }
        return page;
      }
      if (action !== "execute") return null;
      const q = releaseExecute.safeParse(raw);
      if (!q.success || q.data.source !== binding.source) return null;
      const identity = {
        actor: cap.actor,
        scope,
        source: binding.source,
        sessionId: q.data.sessionId,
        target: q.data.target,
        epoch: binding.writeEpoch,
        activationId: binding.activationId,
      };
      if (!reviews.admitsExecution(identity, q.data.preparationRef))
        return null;
      const authorize = async (revision: string) =>
        revision === binding.revision &&
        reviews.admitsExecution(identity, q.data.preparationRef) &&
        (await allowed());
      const result = await inspect.stageReleaseGrab(
        cap.actor,
        {
          source: q.data.source,
          target: q.data.target,
          sessionId: q.data.sessionId,
          confirmPreparationRef: q.data.preparationRef,
        },
        permission,
        { confirmedByUser: true, authorize },
        async (selection, stillCurrent, revision) => {
          if (
            selection.sourceId !== binding.source ||
            !(await authorize(revision)) ||
            !stillCurrent()
          )
            return { state: "not-submitted" } as const;
          return grabExecute(
            {
              actor: cap.actor,
              channel: "mcp",
              productionAuthority: cap.authority,
              revision: binding.revision,
              activationId: binding.activationId,
              writeEpoch: binding.writeEpoch,
              signal: cap.signal,
              stillSignedIn: allowed,
              stillChannelAuthorized: allowed,
            },
            selection,
            stillCurrent,
          );
        },
      );
      return (await allowed())
        ? projectReleaseGrabOutput(
            result,
            {
              source: q.data.source,
              target: q.data.target,
              sessionId: q.data.sessionId,
              preparationRef: q.data.preparationRef,
              confirmed: true,
            },
            "mcp",
          )
        : null;
    } finally {
      digest.fill(0);
    }
  };
}
