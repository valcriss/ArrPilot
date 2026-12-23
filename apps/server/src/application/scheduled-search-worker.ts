import type {
  acquireStartupDatabase,
  CommandReceipt,
  ScheduledDueRule,
  SchedulerObservation,
  SchedulerRunBinding,
  ScheduledDraftTarget,
  RunOutcome,
} from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createVerifiedTargetedSearchTransport } from "./verified-targeted-search-command.js";
import {
  createScheduledSearchNativeObserver,
  type ScheduledTargetObservation,
} from "./scheduled-search-native-observer.js";
import type { VerifiedArrConnect } from "./verified-arr-status.js";
import { wantedTargetKey } from "./private-targeted-search-plan.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "listDueSchedulerRules"
  | "claimSchedulerRun"
  | "readSchedulerRun"
  | "finishSchedulerRun"
  | "runSchedulerCommand"
  | "readActiveArrWriteBinding"
  | "readActiveArrWriteKey"
  | "runPersonalMediaPreference"
>;
type Health = (
  rule: ScheduledDueRule,
  signal: AbortSignal,
) => Promise<SchedulerObservation | null>;
type Observe = (
  run: SchedulerRunBinding,
  claimId: string,
  target: ScheduledDraftTarget,
  signal: AbortSignal,
) => Promise<ScheduledTargetObservation>;
type Connect = NonNullable<
  Parameters<typeof createVerifiedTargetedSearchTransport>[0]["connect"]
>;
/** Internal one-cycle worker. The still-current rule/claim controls every
 * read, reservation, admission and exact native dispatch; never a fabricated
 * Web session. A real, trusted health/maintenance provider must explicitly
 * be supplied before this can be installed into a runtime. */
export function createScheduledSearchWorker({
  store,
  approval,
  openEnvelope,
  observeHealth,
  connect,
  commandConnect,
  observe,
}: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  observeHealth: Health;
  connect?: VerifiedArrConnect;
  commandConnect?: Connect;
  observe?: Observe;
}) {
  const observeTarget =
    observe ??
    createScheduledSearchNativeObserver({
      store,
      approval,
      openEnvelope,
      ...(connect ? { connect } : {}),
    });
  let busy = false;
  async function cycle(rule: ScheduledDueRule, signal: AbortSignal) {
    const firstHealth = await observeHealth(rule, signal);
    if (
      !firstHealth ||
      signal.aborted ||
      firstHealth.sourceId !== rule.sourceId ||
      firstHealth.activationId !== rule.activationId
    )
      return false;
    const claim = await store.claimSchedulerRun(rule.ruleId, firstHealth);
    if (claim.state !== "claimed") return false;
    const run = await store.readSchedulerRun(claim.runId, claim.claimId);
    if (!run || run.ruleId !== claim.ruleId) {
      await store.finishSchedulerRun(
        claim.runId,
        claim.claimId,
        "invalid-evidence",
      );
      return true;
    }
    const d = run.draft,
      pin = approval.find(d.sourceId);
    let outcome: RunOutcome = "cycle-finished",
      entered = false;
    const budget = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
    const digest = pin ? Buffer.from(pin.keySha256, "hex") : null;
    try {
      if (!pin || !digest) {
        outcome = "source-unavailable";
        return true;
      }
      const getBinding = () =>
        store.readActiveArrWriteBinding(
          d.creatorId,
          d.sourceId,
          pin.baseUrl,
          pin.address,
          digest,
          openEnvelope,
        );
      const initial = await getBinding();
      if (!initial || initial.writeEpoch !== d.writeEpoch) {
        outcome = "invalid-evidence";
        return true;
      }
      const guard = async () => {
        if (budget.aborted) return false;
        const current = await store.readSchedulerRun(run.runId, claim.claimId);
        if (
          !current ||
          current.ruleId !== run.ruleId ||
          current.draft.activationId !== d.activationId ||
          current.draft.writeEpoch !== d.writeEpoch ||
          current.draft.sourceId !== d.sourceId
        )
          return false;
        const fresh = await getBinding();
        return (
          fresh?.revision === initial.revision &&
          fresh.writeEpoch === initial.writeEpoch &&
          !budget.aborted
        );
      };
      const health = async () => {
        if (!(await guard())) return null;
        const h = await observeHealth(rule, budget);
        return h?.sourceId === d.sourceId &&
          h.activationId === d.activationId &&
          !budget.aborted &&
          Number.isSafeInteger(h.observedAtMs) &&
          h.observedAtMs <= Date.now() &&
          Date.now() - h.observedAtMs <= 30000
          ? h
          : null;
      };
      const canContinue = async () =>
        (await guard()) &&
        (await health())?.state === "ready" &&
        (await guard());
      const native = createVerifiedTargetedSearchTransport({
        admit: approval.admit,
        ...(commandConnect ? { connect: commandConnect } : {}),
        readKey: async (id, readSignal) =>
          id !== d.sourceId || readSignal.aborted || !(await guard())
            ? null
            : store.readActiveArrWriteKey(
                d.creatorId,
                id,
                pin.baseUrl,
                pin.address,
                digest,
                openEnvelope,
                initial.revision,
                d.writeEpoch,
              ),
      })(
        {
          kind: initial.kind === "radarr" ? "Radarr" : "Sonarr",
          instanceId: d.sourceId,
          storedBaseUrl: initial.baseUrl,
          addresses: [pin.address],
        },
        { signal: budget, canContinue },
      );
      const targets = [...d.targets].sort(
        (a, b) => b.priority - a.priority || a.key.localeCompare(b.key),
      );
      let attempted = 0,
        achieved = 0;
      const ending = (receipt: CommandReceipt, target: ScheduledDraftTarget) =>
        receipt.channel === "scheduler" &&
        receipt.schedulerRunId === run.runId &&
        receipt.operation === "targeted-search" &&
        receipt.sourceId === d.sourceId &&
        wantedTargetKey(receipt.target) === wantedTargetKey(target.target);
      const freshObservation = async (target: ScheduledDraftTarget) => {
        const o = await observeTarget(run, claim.claimId, target, budget);
        if (
          o.targetKey !== target.key ||
          !Number.isSafeInteger(o.observedAtMs) ||
          o.observedAtMs > Date.now() ||
          Date.now() - o.observedAtMs > 30000
        )
          return "invalid-evidence" as const;
        return o.state;
      };
      for (const target of targets) {
        if (attempted >= d.perRun) break;
        const h = await health();
        if (!h) {
          outcome = "invalid-evidence";
          break;
        }
        if (h.state !== "ready") {
          outcome =
            h.state === "maintenance" ? "maintenance" : "source-unavailable";
          break;
        }
        const state = await freshObservation(target);
        if (state === "achieved") {
          achieved++;
          continue;
        }
        if (state === "skip") continue;
        if (state !== "eligible") {
          outcome = state === "unavailable" ? "source-unavailable" : state;
          break;
        }
        // No callback can submit a command without atomic reservation.
        const ready = await health();
        if (ready?.state !== "ready") {
          outcome =
            ready?.state === "maintenance"
              ? "maintenance"
              : "source-unavailable";
          break;
        }
        const reserved = await store.runSchedulerCommand(
          run.runId,
          claim.claimId,
          "reserve",
          { targetKey: target.key },
          ready,
        );
        if (reserved.state !== "recorded") {
          if (!(await guard())) {
            outcome = "invalid-evidence";
            break;
          }
          continue;
        }
        entered = true;
        attempted++;
        if (
          !ending(reserved.receipt, target) ||
          reserved.receipt.state !== "reserved"
        ) {
          outcome = "uncertain";
          break;
        }
        const cl = await store.runSchedulerCommand(
          run.runId,
          claim.claimId,
          "claim",
          { targetKey: target.key },
          (await health()) ?? undefined,
        );
        if (
          cl.state !== "claimed" ||
          !ending(cl.receipt, target) ||
          cl.receipt.state !== "dispatching" ||
          cl.receipt.operationId !== reserved.receipt.operationId
        ) {
          outcome = "uncertain";
          break;
        }
        const proof = { targetKey: target.key, commandClaimId: cl.claimId };
        const admission = await store.runSchedulerCommand(
          run.runId,
          claim.claimId,
          "admit-dispatch",
          proof,
          (await health()) ?? undefined,
        );
        if (admission.state !== "admitted") {
          outcome = "uncertain";
          break;
        }
        // Reobserve exact target/profile/queue/exclusion after durable
        // admission. An ambiguous post-admission failure is never retried.
        if (
          !(await canContinue()) ||
          (await freshObservation(target)) !== "eligible" ||
          !(await canContinue())
        ) {
          await store.runSchedulerCommand(run.runId, claim.claimId, "settle", {
            ...proof,
            outcome: "outcome-unknown",
          });
          outcome = "uncertain";
          break;
        }
        const result = await native({
          sourceId: d.sourceId,
          operationId: cl.receipt.operationId,
          operation: "targeted-search",
          channel: "scheduler",
          schedulerRunId: run.runId,
          target: cl.receipt.target,
        });
        const settled = await store.runSchedulerCommand(
          run.runId,
          claim.claimId,
          "settle",
          result.status === "accepted"
            ? {
                ...proof,
                outcome: "accepted",
                nativeCommandId: result.nativeCommandId,
              }
            : { ...proof, outcome: "outcome-unknown" },
        );
        if (
          result.status !== "accepted" ||
          settled.state !== "recorded" ||
          !ending(settled.receipt, target) ||
          settled.receipt.state !== "accepted" ||
          settled.receipt.nativeCommandId !== result.nativeCommandId
        ) {
          outcome = "uncertain";
          break;
        }
        entered = false;
      }
      if (achieved === targets.length && outcome === "cycle-finished")
        outcome = "target-achieved";
      return true;
    } catch {
      outcome = entered ? "uncertain" : "source-unavailable";
      return true;
    } finally {
      digest?.fill(0);
      // The durable run is closed even when its cancellation signal fired.
      await store.finishSchedulerRun(run.runId, claim.claimId, outcome);
    }
  }
  return async (signal: AbortSignal) => {
    if (signal.aborted || busy) return { state: "busy" } as const;
    busy = true;
    try {
      const due = await store.listDueSchedulerRules();
      for (const rule of due) {
        if (signal.aborted) break;
        if (await cycle(rule, signal))
          return { state: "cycle-reviewed" } as const;
      }
      return { state: "idle" } as const;
    } catch {
      return { state: "unavailable" } as const;
    } finally {
      busy = false;
    }
  };
}
