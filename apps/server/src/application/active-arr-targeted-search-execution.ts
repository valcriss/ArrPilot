import type { NativeCommandStore } from "./native-command-access.js";
import {
  isProductionNativeCommandAuthority,
  productionNativeCommandBinding,
} from "@arrpilot/database";
import { customCommandWebProof } from "./custom-web-action-policy.js";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import type {
  createPrivateArrDraftInspection,
  createPrivateRead,
} from "./private-arr-draft-inspection.js";
import {
  privateWantedInput,
  privateWantedOutput,
  matchesPrivateWantedPage,
} from "./private-arr-wanted.js";
import { wantedTargetKey } from "./private-targeted-search-plan.js";
import { createActiveArrTargetedSearchAttempt } from "./active-arr-targeted-search-attempt.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readActiveArrWriteBinding" | "readActiveArrWriteKey" | "runArrCommandLedger"
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      | "readProductionNativeCommandBinding"
      | "readProductionNativeCommandKey"
      | "runProductionNativeCommandLedger"
    >
  > &
  NativeCommandStore;
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];
export const targetedSearchExecuteQuery = privateWantedInput.refine(
  (q) =>
    q.mode === "missing" &&
    q.monitored &&
    q.triage === true &&
    q.selection?.length === 1 &&
    q.targetedSearch?.stage === "confirm",
);
/** Shared explicit execution handler. The caller must enforce Web session and
 * CSRF or separately consented live OAuth search/write scope. A read-only
 * caller cannot reach the distinct command route. */
export function createTargetedSearchExecution({
  approval,
  store,
  openEnvelope,
  inspectWanted,
  commandConnect,
}: {
  approval: ReturnType<typeof parsePrivateArrApproval>;
  store: Store;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  inspectWanted: ReturnType<
    typeof createPrivateArrDraftInspection
  >["inspectWanted"];
  commandConnect?: NonNullable<
    Parameters<typeof createActiveArrTargetedSearchAttempt>[0]["connect"]
  >;
}) {
  const dispatchTargeted = createActiveArrTargetedSearchAttempt({
    approval,
    store,
    openEnvelope,
    ...(commandConnect ? { connect: commandConnect } : {}),
  });
  return async (
    actor: string,
    scope: string,
    raw: unknown,
    channel: "web" | "mcp",
    permission: Permission,
  ) => {
    const denied = { state: "not-submitted" } as const;
    const query = targetedSearchExecuteQuery.safeParse(raw);
    if (
      !query.success ||
      query.data.targetedSearch?.stage !== "confirm" ||
      !query.data.selection?.[0]
    )
      return denied;
    const candidate = permission.productionCommandAuthority;
    if (
      candidate !== undefined &&
      !isProductionNativeCommandAuthority(candidate)
    )
      return denied;
    const native = candidate;
    const nativeBinding = productionNativeCommandBinding(native);
    if (
      native !== undefined &&
      (!nativeBinding ||
        nativeBinding.actor !== actor ||
        nativeBinding.operation !== "targeted-search" ||
        nativeBinding.source !== query.data.source ||
        channel !== "mcp" ||
        permission.customRead ||
        !store.readProductionNativeCommandBinding ||
        !store.readProductionNativeCommandKey ||
        !store.runProductionNativeCommandLedger)
    )
      return denied;
    const custom = customCommandWebProof(
      permission.customRead,
      channel,
      "targeted-search",
    );
    if (custom === null) return denied;
    const pin = approval.find(query.data.source);
    if (!pin) return denied;
    const digest = Buffer.from(pin.keySha256, "hex");
    let entered = false;
    try {
      const writeBinding = () =>
        native && nativeBinding
          ? store.readProductionNativeCommandBinding!(
              actor,
              query.data.source,
              pin.baseUrl,
              pin.address,
              digest,
              native,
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
              ...(custom ? ([custom] as const) : []),
            );
      const binding = await writeBinding();
      if (
        !binding ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return denied;
      const target = query.data.selection[0],
        ref = query.data.targetedSearch.preparationRef;
      const scoped = {
        ...permission,
        selectionScope: scope,
        planPreferences: true as const,
        planWriteEpoch: binding.writeEpoch,
      };
      // Explicit launch is a different action; it requires an existing
      // confirmed review from this exact write approval epoch and session.
      const initial = privateWantedOutput.safeParse(
        await inspectWanted(actor, query.data, {
          ...scoped,
          targetedExecutionReview: true,
        }),
      );
      if (
        !initial.success ||
        initial.data.state !== "observed" ||
        !matchesPrivateWantedPage(initial.data, query.data)
      )
        return denied;
      const plan = initial.data.targetedSearchPlan,
        item = plan?.items[0];
      if (
        plan?.state !== "confirmed-preview" ||
        plan.preparationRef !== ref ||
        plan.items.length !== 1 ||
        plan.personalExclusions !== "owner-observed" ||
        item?.personalExclusion !== "none" ||
        item.reasons.length !== 0 ||
        wantedTargetKey(item.target) !== wantedTargetKey(target)
      )
        return denied;
      const deadline = performance.now() + 15000;
      const guard = async () =>
        !permission.signal.aborted &&
        performance.now() < deadline &&
        (await permission.stillSignedIn()) &&
        !permission.signal.aborted;
      entered = true;
      return await dispatchTargeted(
        actor,
        {
          sourceId: binding.id,
          revision: binding.revision,
          writeEpoch: binding.writeEpoch,
          operationId: ref,
          channel,
          target,
        },
        {
          signal: permission.signal,
          stillAuthorized: guard,
          ...(custom ? { customCommand: custom } : {}),
          ...(native ? { productionAuthority: native } : {}),
          beforeDispatch: async () => {
            if (!(await guard())) return false;
            // Re-observe with the now-reserved own command as the sole allowed
            // blocker. Cross-owner conflicts were excluded atomically by reserve.
            const finalQuery = {
              ...query.data,
              targetedSearch: { stage: "prepare" as const },
            };
            const fresh = privateWantedOutput.safeParse(
              await inspectWanted(actor, finalQuery, scoped),
            );
            if (
              !fresh.success ||
              fresh.data.state !== "observed" ||
              !matchesPrivateWantedPage(fresh.data, finalQuery)
            )
              return false;
            const p = fresh.data.targetedSearchPlan,
              r = p?.items[0];
            return (
              p?.state === "blocked" &&
              p.queueCoverage === "complete-identities" &&
              p.personalExclusions === "owner-observed" &&
              p.items.length === 1 &&
              r !== undefined &&
              wantedTargetKey(r.target) === wantedTargetKey(target) &&
              r.qualityProfileId === item.qualityProfileId &&
              r.lastSearchAt === item.lastSearchAt &&
              r.personalExclusion === "none" &&
              r.localConflict === "own-unresolved" &&
              r.reasons.length === 1 &&
              r.reasons[0] === "own-command-unresolved" &&
              (await guard())
            );
          },
        },
      );
    } catch {
      return entered ? { state: "needs-reconciliation" as const } : denied;
    } finally {
      digest.fill(0);
    }
  };
}
