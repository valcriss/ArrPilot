import {
  productionNativeReleaseGroupBinding,
  productionNativeReleaseGroupContext,
  productionNativeReleaseGroupReviewStamp,
  type ProductionNativeReleaseGroupAuthority,
  type NativeReleaseGroupContext,
  type acquireStartupDatabase,
} from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import { createActiveReleaseGrabExecution } from "./active-release-grab-execution.js";
import { createPrivateCommandObservation } from "./private-command-observation.js";
import type { ReleaseEvidenceFingerprints } from "./private-release-evidence-fingerprint.js";
import { projectReleaseGrabOutput } from "./active-release-grab-workflow.js";
import {
  privateReleasePageOutput,
  matchesPrivateReleasePage,
} from "./private-arr-release-search.js";
import {
  exactCommandReceipt,
  matchesProductionCommandTarget,
  releaseReview,
} from "./production-native-command-contract.js";
import {
  createProductionReleaseGroupPlans,
  releaseGroupPrepareInput,
  releaseGroupExecuteInput,
  releaseGroupCancelInput,
} from "./production-release-group-plan.js";
import {
  releaseGroupReceiptInput,
  releaseGroupPreparedOutput,
  releaseGroupExecutionOutput,
  type ProductionReleaseGroupAction,
} from "./production-release-group-contract.js";
type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Cap = Readonly<{
  actor: string;
  authority: ProductionNativeReleaseGroupAuthority;
  signal: AbortSignal;
  stillAuthorized: () => Promise<boolean>;
  mintChild: (
    context: NativeReleaseGroupContext,
  ) => Promise<ProductionNativeReleaseGroupAuthority | null>;
  admitChildWrite: () => boolean;
}>;
/** Internal production service. Group-only review cache and exact child
 * material/ledger credential; no singleton or Web credentials can substitute.
 * Runtime admission must separately enable the explicit scope and per-child quota. */
export function createProductionReleaseGroupService({
  store,
  approval,
  openEnvelope,
  fingerprints,
  readConnect,
  releaseConnect,
}: {
  store: Lease;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  fingerprints: ReleaseEvidenceFingerprints;
  readConnect?: NonNullable<
    Parameters<typeof createPrivateArrDraftInspection>[0]["connect"]
  >;
  releaseConnect?: NonNullable<
    Parameters<typeof createActiveReleaseGrabExecution>[0]["connect"]
  >;
}) {
  const options = {
    store,
    approval,
    openEnvelope,
    ...(readConnect ? { connect: readConnect } : {}),
  };
  const inspect = createPrivateArrDraftInspection(options, "private-web", {
    releaseGrabStaging: true,
    releaseGroupOnly: true,
  });
  const execute = createActiveReleaseGrabExecution({
    store,
    approval,
    openEnvelope,
    fingerprints,
    nativeQualified: () => true,
    ...(releaseConnect ? { connect: releaseConnect } : {}),
  });
  const observe = createPrivateCommandObservation(options, store, fingerprints);
  const plans = createProductionReleaseGroupPlans();
  return async (
    cap: Cap,
    action: ProductionReleaseGroupAction,
    raw: unknown,
  ) => {
    const binding = productionNativeReleaseGroupBinding(cap.authority),
      context = productionNativeReleaseGroupContext(cap.authority),
      stamp = productionNativeReleaseGroupReviewStamp(cap.authority);
    if (
      !binding ||
      !context ||
      !stamp ||
      binding.actor !== cap.actor ||
      binding.operation !== "release-grab" ||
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
    const digest = Buffer.from(pin.keySha256, "hex"),
      scope = "production-native-release-group:" + stamp;
    const identity = {
      actor: cap.actor,
      scope,
      source: binding.source,
      revision: binding.revision,
      activationId: binding.activationId,
      writeEpoch: binding.writeEpoch,
    };
    const allowed = async (authority = cap.authority) => {
      if (
        cap.signal.aborted ||
        !(await cap.stillAuthorized()) ||
        productionNativeReleaseGroupReviewStamp(authority) !== stamp
      )
        return false;
      const live = await store.readProductionNativeReleaseGroupBinding(
        cap.actor,
        binding.source,
        pin.baseUrl,
        pin.address,
        digest,
        authority,
        openEnvelope,
      );
      return (
        !!live &&
        live.revision === binding.revision &&
        live.activationId === binding.activationId &&
        live.writeEpoch === binding.writeEpoch &&
        !cap.signal.aborted &&
        (await cap.stillAuthorized())
      );
    };
    const permission = (authority = cap.authority) => ({
      signal: cap.signal,
      stillSignedIn: () => allowed(authority),
      productionCommandAuthority: authority,
      selectionScope: scope,
    });
    const lookup = (
      selection: import("./production-release-group-plan.js").ReleaseGroupSelection,
    ) => ({
      source: binding.source,
      target: selection.target,
      sessionId: selection.sessionId,
      confirmPreparationRef: selection.preparationRef,
    });
    try {
      if (!(await allowed())) return null;
      if (action === "receipt" || action === "observe") {
        const q = releaseGroupReceiptInput.safeParse(raw);
        if (
          !q.success ||
          q.data.source !== binding.source ||
          context.stage !== "receipt" ||
          context.childId !== q.data.operationId ||
          context.groupRef !== q.data.groupRef ||
          context.planDigest !== q.data.planDigest ||
          context.position !== q.data.position ||
          context.size !== q.data.size ||
          !matchesProductionCommandTarget(
            context.selection.target,
            q.data.selection.target,
          ) ||
          context.selection.sessionId !== q.data.selection.sessionId ||
          context.selection.preparationRef !==
            q.data.selection.preparationRef ||
          context.selection.rank !== q.data.selection.rank
        )
          return null;
        const id = {
          sourceId: binding.source,
          operationId: q.data.operationId,
        };
        if (action === "observe") {
          const result = await observe(
            cap.actor,
            { source: q.data.source, operationId: q.data.operationId },
            permission(),
          );
          return result && (await allowed()) ? result : null;
        }
        const result = await store.runProductionNativeReleaseGroupLedger(
          cap.actor,
          "read",
          id,
          cap.authority,
        );
        const receipt =
          result.state === "visible"
            ? exactCommandReceipt(
                result.receipt,
                "release-grab",
                binding.source,
                q.data.operationId,
              )
            : null;
        return receipt &&
          matchesProductionCommandTarget(
            receipt.target,
            q.data.selection.target,
          ) &&
          (await allowed())
          ? { state: "visible", receipt }
          : null;
      }
      if (context.stage !== "review") return null;
      if (action === "review") {
        const q = releaseReview.safeParse(raw);
        if (!q.success || q.data.source !== binding.source) return null;
        const output = privateReleasePageOutput.safeParse(
          await inspect.inspectReleases(cap.actor, q.data, permission()),
        );
        return output.success &&
          matchesPrivateReleasePage(output.data, q.data) &&
          (await allowed())
          ? output.data
          : null;
      }
      if (action === "cancel") {
        const q = releaseGroupCancelInput.safeParse(raw);
        if (
          !q.success ||
          q.data.source !== binding.source ||
          !plans.cancel(identity, q.data)
        )
          return null;
        return { state: "cancelled", ...q.data };
      }
      if (action === "prepare") {
        const q = releaseGroupPrepareInput.safeParse(raw);
        if (!q.success || q.data.source !== binding.source) return null;
        const proof = [];
        for (const item of q.data.items) {
          if (!(await allowed())) return null;
          const p = await inspect.readReleaseGroupSelection(
            cap.actor,
            lookup(item),
            permission(),
            item,
          );
          if (!p) return null;
          proof.push(p);
        }
        if (!(await allowed())) return null;
        const plan = plans.prepare(
          identity,
          q.data,
          proof.map((p) => ({
            selection: p.selection,
            expiresAt: p.expiresAt,
            evidenceDigest: p.evidenceDigest,
            releaseIdentityDigest: p.releaseIdentityDigest,
          })),
        );
        if (!plan) return null;
        const result = releaseGroupPreparedOutput.safeParse({
          state: "prepared",
          source: binding.source,
          plan,
          previews: proof.map((p) => ({
            selection: p.selection,
            candidate: p.candidate,
          })),
        });
        return result.success ? result.data : null;
      }
      if (action !== "execute") return null;
      const q = releaseGroupExecuteInput.safeParse(raw);
      if (!q.success || q.data.source !== binding.source || !(await allowed()))
        return null;
      const plan = plans.consume(identity, q.data);
      if (!plan) return null;
      type Status =
        | "accepted"
        | "rejected"
        | "not-qualified"
        | "not-submitted"
        | "cancelled-before-dispatch"
        | "needs-reconciliation"
        | "not-attempted";
      const children = plan.entries.map((entry, i) => ({
        operationId: plan.childIds[i]!,
        selection: entry.selection,
        status: "not-attempted" as Status,
        transfer: "not-checked" as const,
        file: "not-checked" as const,
      }));
      for (const [i, entry] of plan.entries.entries()) {
        const child = children[i]!;
        if (!(await allowed())) break;
        const authority = await cap.mintChild({
          stage: "child",
          groupRef: plan.groupRef,
          planDigest: plan.planDigest,
          childId: child.operationId,
          position: i + 1,
          size: children.length,
          selection: entry.selection,
        });
        if (!authority || !(await allowed(authority))) {
          child.status = "not-submitted";
          break;
        }
        const current = await inspect.readReleaseGroupSelection(
          cap.actor,
          lookup(entry.selection),
          permission(authority),
          entry.selection,
        );
        if (
          !current ||
          current.evidenceDigest !== entry.evidenceDigest ||
          current.releaseIdentityDigest !== entry.releaseIdentityDigest ||
          current.expiresAt !== entry.expiresAt
        ) {
          child.status = "not-qualified";
          break;
        }
        if (!cap.admitChildWrite()) {
          child.status = "not-submitted";
          break;
        }
        const authorize = async (revision: string) =>
          revision === binding.revision && (await allowed(authority));
        const result = await inspect.stageReleaseGrab(
          cap.actor,
          lookup(entry.selection),
          permission(authority),
          { confirmedByUser: true, authorize },
          async (selection, stillCurrent, revision) => {
            if (
              selection.operationId !== child.operationId ||
              selection.sourceId !== binding.source ||
              !(await authorize(revision)) ||
              !stillCurrent()
            )
              return { state: "not-submitted" } as const;
            return execute(
              {
                actor: cap.actor,
                channel: "mcp",
                productionAuthority: authority,
                revision: binding.revision,
                activationId: binding.activationId,
                writeEpoch: binding.writeEpoch,
                signal: cap.signal,
                stillSignedIn: () => allowed(authority),
                stillChannelAuthorized: () => allowed(authority),
              },
              selection,
              stillCurrent,
            );
          },
        );
        if (!(await allowed(authority))) return null;
        const projected = projectReleaseGrabOutput(
          result,
          {
            source: binding.source,
            target: entry.selection.target,
            sessionId: entry.selection.sessionId,
            preparationRef: entry.selection.preparationRef,
            confirmed: true,
          },
          "mcp",
        );
        child.status =
          projected?.state === "staged" &&
          projected.operationId === child.operationId
            ? projected.acknowledgment
            : projected?.state === "not-qualified"
              ? "not-qualified"
              : "needs-reconciliation";
        if (child.status !== "accepted") break;
      }
      if (!(await allowed())) return null;
      const result = releaseGroupExecutionOutput.safeParse({
        state: children.every((c) => c.status === "accepted")
          ? "complete"
          : "stopped",
        source: binding.source,
        groupRef: plan.groupRef,
        planDigest: plan.planDigest,
        children,
      });
      return result.success ? result.data : null;
    } finally {
      digest.fill(0);
    }
  };
}
