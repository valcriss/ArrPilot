import {
  productionNativeTargetedBatchBinding,
  productionNativeTargetedBatchContext,
  productionNativeTargetedBatchStamp,
  type NativeTargetedBatchContext,
  type ProductionNativeTargetedBatchAuthority,
  type acquireStartupDatabase,
} from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import {
  createTargetedSearchBatchExecution,
  nativeTargetedBatchPlanDigest,
  targetedBatchChildId,
} from "./active-arr-targeted-batch-execution.js";
import { createPrivateCommandObservation } from "./private-command-observation.js";
import { createPrivateCommandReconciliation } from "./private-command-reconciliation.js";
import {
  privateWantedOutput,
  matchesPrivateWantedPage,
  privateWantedInput,
} from "./private-arr-wanted.js";
import {
  batchWantedInput,
  exactTargetedBatchReceipt,
  productionTargetedBatchInput,
  type ProductionTargetedBatchAction,
} from "./production-targeted-batch-contract.js";
import { matchesProductionCommandTarget } from "./production-native-command-contract.js";
import type { createTargetedSearchExecution } from "./active-arr-targeted-search-execution.js";
type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Cap = Readonly<{
  actor: string;
  authority: ProductionNativeTargetedBatchAuthority;
  signal: AbortSignal;
  stillAuthorized: () => Promise<boolean>;
  mintChild: (
    context: NativeTargetedBatchContext,
  ) => Promise<ProductionNativeTargetedBatchAuthority | null>;
}>;
export function createProductionTargetedBatchService({
  store,
  approval,
  openEnvelope,
  readConnect,
  targetedConnect,
}: {
  store: Lease;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  readConnect?: NonNullable<
    Parameters<typeof createPrivateArrDraftInspection>[0]["connect"]
  >;
  targetedConnect?: NonNullable<
    Parameters<typeof createTargetedSearchExecution>[0]["commandConnect"]
  >;
}) {
  const options = {
    store,
    approval,
    openEnvelope,
    ...(readConnect ? { connect: readConnect } : {}),
  };
  const inspect = createPrivateArrDraftInspection(options, "private-web");
  const execute = createTargetedSearchBatchExecution({
    ...options,
    inspectWanted: inspect.inspectWanted,
    ...(targetedConnect ? { commandConnect: targetedConnect } : {}),
  });
  const observe = createPrivateCommandObservation(options, store);
  const reconcile = createPrivateCommandReconciliation({
    store,
    approval,
    openEnvelope,
    observe,
  });
  return async (
    cap: Cap,
    action: ProductionTargetedBatchAction,
    raw: unknown,
  ) => {
    const q = productionTargetedBatchInput(action, raw),
      binding = productionNativeTargetedBatchBinding(cap.authority),
      context = productionNativeTargetedBatchContext(cap.authority),
      stamp = productionNativeTargetedBatchStamp(cap.authority);
    if (
      !q ||
      !binding ||
      !context ||
      !stamp ||
      binding.actor !== cap.actor ||
      binding.source !== q.source ||
      cap.signal.aborted
    )
      return null;
    const pin = approval.find(q.source);
    if (
      !pin ||
      pin.allowPlainHttp === true ||
      !pin.baseUrl.startsWith("https://")
    )
      return null;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      const current = () =>
        store.readProductionNativeTargetedBatchBinding(
          cap.actor,
          q.source,
          pin.baseUrl,
          pin.address,
          digest,
          cap.authority,
          openEnvelope,
        );
      const allowed = async () => {
        if (cap.signal.aborted || !(await cap.stillAuthorized())) return false;
        const live = await current();
        return (
          !!live &&
          live.revision === binding.revision &&
          live.activationId === binding.activationId &&
          live.writeEpoch === binding.writeEpoch &&
          !cap.signal.aborted
        );
      };
      if (!(await allowed())) return null;
      const scope = "production-native-targeted-batch:" + stamp;
      const permission = {
        signal: cap.signal,
        stillSignedIn: allowed,
        productionCommandAuthority: cap.authority,
        selectionScope: scope,
      };
      if ((action === "receipt" || action === "reconcile") && "batchRef" in q) {
        if (context.stage !== "receipt") return null;
        const operationId = targetedBatchChildId(
          q.batchRef,
          q.source,
          q.position - 1,
          q.target,
        );
        if (
          context.childId !== operationId ||
          context.batchRef !== q.batchRef ||
          context.planDigest !== q.planDigest ||
          context.position !== q.position ||
          context.size !== q.size ||
          !matchesProductionCommandTarget(context.target, q.target)
        )
          return null;
        const read = async () => {
          const r = await store.runProductionNativeTargetedBatchLedger(
            cap.actor,
            "read",
            { sourceId: q.source, operationId },
            cap.authority,
          );
          return r.state === "visible"
            ? exactTargetedBatchReceipt(r.receipt, q)
            : null;
        };
        const receipt = await read();
        if (!receipt) return null;
        const result =
          action === "receipt"
            ? { state: "visible", receipt }
            : await reconcile(
                cap.actor,
                { source: q.source, operationId },
                permission,
              );
        return (await allowed()) ? result : null;
      }
      if (context.stage !== "review" || !("targets" in q)) return null;
      const input = batchWantedInput(q);
      if (!privateWantedInput.safeParse(input).success) return null;
      if (action === "review") {
        const observed = privateWantedOutput.safeParse(
          await inspect.inspectWanted(cap.actor, input, {
            ...permission,
            planPreferences: true,
            planWriteEpoch: binding.writeEpoch,
          }),
        );
        if (
          !observed.success ||
          !matchesPrivateWantedPage(observed.data, input) ||
          !(await allowed())
        )
          return null;
        const page = observed.data,
          plan = page.state === "observed" ? page.targetedSearchPlan : null;
        const planDigest =
          plan?.state === "confirmed-preview" &&
          plan.preparationRef === q.preparationRef
            ? nativeTargetedBatchPlanDigest(
                cap.actor,
                {
                  id: binding.source,
                  revision: binding.revision,
                  writeEpoch: binding.writeEpoch,
                },
                plan.preparationRef,
                plan.items,
              )
            : null;
        return { state: "batch-review", page, planDigest };
      }
      if (
        action !== "execute" ||
        !("planDigest" in q) ||
        typeof q.planDigest !== "string"
      )
        return null;
      const result = await execute(cap.actor, scope, input, "mcp", permission, {
        expectedPlanDigest: q.planDigest,
        mintChild: cap.mintChild,
      });
      return (await allowed())
        ? result.state === "batch-result"
          ? { ...result, planDigest: q.planDigest }
          : result
        : null;
    } finally {
      digest.fill(0);
    }
  };
}
