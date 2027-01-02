import type { ProductionNativeMonitoringCapability } from "./native-monitoring-credential.js";
import type { NativeGroupChildBinding } from "@arrpilot/database";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  createActiveEpisodeMonitoringExecution,
  episodeMonitoringPrepareQuery,
  type EpisodeMonitoringCapability,
} from "./active-episode-monitoring-execution.js";
import {
  episodeMonitoringReviewOutput,
  episodeMonitoringExecutionOutput,
  episodeMonitoringReceiptOutput,
  episodeMonitoringReceipt,
  matchesEpisodeMonitoringReview,
} from "./episode-monitoring-web-contract.js";
import {
  maxEpisodeMonitoringBatchSize,
  episodeMonitoringBatchInput,
  episodeMonitoringBatchDigest,
  episodeMonitoringBatchChildId,
  episodeMonitoringBatchResult,
  matchesEpisodeMonitoringBatchResult,
  type EpisodeMonitoringBatchInput,
} from "./sonarr-episode-monitoring-batch-contract.js";

const ref = z.uuidv4(),
  digest = z.string().regex(/^[0-9a-f]{64}$/u);
const identity = episodeMonitoringPrepareQuery.shape;
const reviewedEpisode = z.strictObject({
  seasonNumber: z.int().min(0).max(999),
  episodeNumber: z.int().min(0).max(999999),
  before: z.boolean(),
  after: z.boolean(),
  hasFile: z.boolean(),
});
const denied = { state: "not-submitted" } as const;
const batchChildReview = z.discriminatedUnion("state", [
  episodeMonitoringReviewOutput.options[0],
  episodeMonitoringReviewOutput.options[1].safeExtend({
    seriesMonitored: z.boolean(),
  }),
  episodeMonitoringReviewOutput.options[2].safeExtend({
    seriesMonitored: z.boolean(),
  }),
]);
const entry = z.discriminatedUnion("outcome", [
  z
    .strictObject({
      ...identity,
      outcome: z.literal("ready"),
      seriesMonitored: z.boolean(),
      episodes: z.array(reviewedEpisode).min(1).max(100),
    })
    .refine(
      (v) =>
        (v.operation !== "add-only" || v.seriesMonitored) &&
        samePositions(v.positions, v.episodes) &&
        v.episodes.some((e) => e.before !== e.after) &&
        v.episodes.every((e) => e.after === (v.operation === "add-only")),
    ),
  z
    .strictObject({
      ...identity,
      outcome: z.literal("already-configured"),
      seriesMonitored: z.boolean(),
    })
    .refine((v) => v.operation !== "add-only" || v.seriesMonitored),
  z.strictObject({
    ...identity,
    outcome: z.enum(["refused", "not-attempted"]),
  }),
]);
export const episodeMonitoringBatchReviewOutput = z.discriminatedUnion(
  "state",
  [
    z.strictObject({ state: z.literal("not-submitted") }),
    z
      .strictObject({
        state: z.literal("batch-review"),
        batchRef: ref,
        planDigest: digest,
        expiresInMs: z.int().min(0).max(120000),
        confirmable: z.boolean(),
        entries: z.array(entry).min(2).max(maxEpisodeMonitoringBatchSize),
        authorization: z.literal("confirmation-required"),
        searchRequested: z.literal(false),
      })
      .refine(
        (v) =>
          v.confirmable === v.entries.some((e) => e.outcome === "ready") &&
          v.confirmable === v.expiresInMs > 0 &&
          unique(v.entries),
      ),
  ],
);
export const episodeMonitoringBatchConfirmInput = z.strictObject({
  batchRef: ref,
  planDigest: digest,
});
export const episodeMonitoringBatchExecutionOutput = z.discriminatedUnion(
  "state",
  [
    z.strictObject({ state: z.literal("not-submitted") }),
    z.strictObject({
      state: z.literal("needs-reconciliation"),
      batchRef: ref,
      planDigest: digest,
    }),
    episodeMonitoringBatchResult,
  ],
);
export const episodeMonitoringBatchReceiptInput = z.strictObject({
  batchRef: ref,
  plan: episodeMonitoringBatchInput,
});
export const episodeMonitoringBatchReceiptOutput = z.discriminatedUnion(
  "state",
  [
    z.strictObject({ state: z.literal("not-submitted") }),
    z.strictObject({
      state: z.literal("batch-receipts"),
      batchRef: ref,
      planDigest: digest,
      entries: z
        .array(
          z.discriminatedUnion("state", [
            z.strictObject({
              ...identity,
              operationId: ref,
              state: z.literal("not-visible"),
            }),
            z
              .strictObject({
                ...identity,
                operationId: ref,
                state: z.literal("visible"),
                receipt: episodeMonitoringReceipt,
              })
              .refine(
                (v) =>
                  sameIdentity(v, v.receipt) &&
                  v.operationId === v.receipt.operationId,
              ),
          ]),
        )
        .min(2)
        .max(maxEpisodeMonitoringBatchSize),
      absence: z.literal("not-established"),
    }),
  ],
);

type Plan = EpisodeMonitoringBatchInput;
type Item = Plan["items"][number];
type ReviewEntry = z.infer<typeof entry>;
type Principal = Readonly<
  Pick<EpisodeMonitoringCapability, "actor" | "scope" | "channel">
>;
export type EpisodeMonitoringBatchAccess = <T>(
  source: string,
  work: (
    cap: EpisodeMonitoringCapability | ProductionNativeMonitoringCapability,
  ) => Promise<T>,
  groupChild: NativeGroupChildBinding,
) => Promise<T | null>;
type Execution = Pick<
  ReturnType<typeof createActiveEpisodeMonitoringExecution>,
  | "prepareBatchChild"
  | "executeBatchChild"
  | "discardBatchChildren"
  | "observeBatchConfigured"
  | "readReceipt"
>;
type BatchResult = z.infer<typeof episodeMonitoringBatchResult>;
const reviewMs = 60000,
  proofMs = 120000,
  executionMs = 60000,
  maxGroups = 2;

const pickIdentity = (x: Item): Item => ({
  source: x.source,
  seriesId: x.seriesId,
  tvdbId: x.tvdbId,
  operation: x.operation,
  includeSpecials: x.includeSpecials,
  positions: x.positions.map((p) => ({ ...p })),
});
type Position = Item["positions"][number];
function samePositions(a: readonly Position[], b: readonly Position[]) {
  return (
    a.length === b.length &&
    a.every((p) =>
      b.some(
        (q) =>
          p.seasonNumber === q.seasonNumber &&
          p.episodeNumber === q.episodeNumber,
      ),
    ) &&
    new Set(b.map((p) => p.seasonNumber + ":" + p.episodeNumber)).size ===
      b.length
  );
}
function sameIdentity(
  a: Item,
  b: {
    source: string | null;
    seriesId: number;
    tvdbId: number;
    operation: Item["operation"];
    positions?: readonly Position[];
    targets?: readonly Position[];
    includeSpecials?: boolean;
  },
) {
  return (
    a.source === b.source &&
    a.seriesId === b.seriesId &&
    a.tvdbId === b.tvdbId &&
    a.operation === b.operation &&
    (b.includeSpecials === undefined ||
      a.includeSpecials === b.includeSpecials) &&
    samePositions(a.positions, b.positions ?? b.targets ?? [])
  );
}
function unique(items: readonly Item[]) {
  return episodeMonitoringBatchInput.safeParse({
    items: items.map(pickIdentity),
  }).success;
}
function samePrincipal(a: Principal, b: Principal) {
  return (
    !!a.actor &&
    !!a.scope &&
    a.actor === b.actor &&
    a.scope === b.scope &&
    a.channel === b.channel
  );
}
export function matchesEpisodeMonitoringBatchReview(
  raw: unknown,
  plan: unknown,
) {
  const r = episodeMonitoringBatchReviewOutput.safeParse(raw),
    p = episodeMonitoringBatchInput.safeParse(plan);
  if (!r.success || !p.success) return false;
  if (r.data.state === "not-submitted") return true;
  return (
    r.data.planDigest === episodeMonitoringBatchDigest(p.data) &&
    r.data.entries.length === p.data.items.length &&
    r.data.entries.every((e, i) => sameIdentity(e, p.data.items[i]!))
  );
}
export function matchesEpisodeMonitoringBatchReceipts(
  raw: unknown,
  query: unknown,
) {
  const r = episodeMonitoringBatchReceiptOutput.safeParse(raw),
    q = episodeMonitoringBatchReceiptInput.safeParse(query);
  if (!r.success || !q.success) return false;
  if (r.data.state === "not-submitted") return true;
  const { plan, batchRef } = q.data;
  return (
    r.data.batchRef === batchRef &&
    r.data.planDigest === episodeMonitoringBatchDigest(plan) &&
    r.data.entries.length === plan.items.length &&
    r.data.entries.every(
      (e, i) =>
        sameIdentity(e, plan.items[i]!) &&
        e.operationId === episodeMonitoringBatchChildId(batchRef, plan, i),
    )
  );
}

/** Explicit group review over the exact singleton capability. Each child
 * acquires its own durable reservation; an uncertain result halts the tail.
 * Parent review is intentionally ephemeral. After restart, use deterministic
 * child receipt identities, never recreate the group or retry a PUT. */
export function createActiveEpisodeMonitoringBatch(
  execution: Execution,
  clock = () => performance.now(),
) {
  const groups = new Map<
    string,
    {
      principal: Principal;
      plan: Plan;
      entries: ReviewEntry[];
      expires: number;
    }
  >();
  const busy = new Set<string>();
  const children = (batchRef: string, plan: Plan) =>
    plan.items.map((_, i) => episodeMonitoringBatchChildId(batchRef, plan, i)!);
  function drop(batchRef: string) {
    const g = groups.get(batchRef);
    if (g) execution.discardBatchChildren(children(batchRef, g.plan));
    groups.delete(batchRef);
  }
  function sweep() {
    const now = clock();
    for (const [id, g] of groups) if (now >= g.expires) drop(id);
  }
  async function access<T>(
    principal: Principal,
    item: Item,
    deadline: number,
    withCap: EpisodeMonitoringBatchAccess,
    groupChild: NativeGroupChildBinding,
    work: (
      cap: EpisodeMonitoringCapability | ProductionNativeMonitoringCapability,
    ) => Promise<T>,
  ) {
    if (clock() >= deadline)
      return { invoked: false, failed: false, value: null };
    let invoked = false;
    try {
      const value = await withCap(
        item.source,
        async (cap) => {
          if (
            !samePrincipal(principal, cap) ||
            cap.permission.signal.aborted ||
            clock() >= deadline
          )
            return null as T | null;
          const signal = AbortSignal.any([
            cap.permission.signal,
            AbortSignal.timeout(Math.max(1, Math.floor(deadline - clock()))),
          ]);
          const stillSignedIn = async () =>
            !signal.aborted &&
            clock() < deadline &&
            (await cap.permission.stillSignedIn());
          if (!(await stillSignedIn())) return null as T | null;
          invoked = true;
          return work({ ...cap, permission: { signal, stillSignedIn } });
        },
        groupChild,
      );
      return { invoked, failed: false, value };
    } catch {
      return { invoked, failed: true, value: null };
    }
  }
  async function prepare(
    principal: Principal,
    raw: unknown,
    withCap: EpisodeMonitoringBatchAccess,
  ) {
    const q = episodeMonitoringBatchInput.safeParse(raw);
    if (
      !q.success ||
      !samePrincipal(principal, principal) ||
      busy.has(principal.actor) ||
      busy.size >= maxGroups
    )
      return denied;
    sweep();
    for (const [id, g] of groups)
      if (samePrincipal(principal, g.principal)) drop(id);
    if (groups.size + busy.size >= maxGroups) return denied;
    busy.add(principal.actor);
    const plan = q.data,
      batchRef = randomUUID(),
      planDigest = episodeMonitoringBatchDigest(plan)!,
      started = clock(),
      deadline = started + reviewMs,
      expires = started + proofMs,
      ids = children(batchRef, plan);
    const entries: ReviewEntry[] = [];
    let retained = false;
    try {
      for (const [i, item] of plan.items.entries()) {
        const base = pickIdentity(item);
        if (clock() >= deadline) {
          entries.push({ ...base, outcome: "not-attempted" });
          continue;
        }
        const response = await access(
          principal,
          item,
          deadline,
          withCap,
          { batchRef, planDigest, childId: ids[i]! },
          (cap) => execution.prepareBatchChild(cap, item, ids[i]!),
        );
        const checked = batchChildReview.safeParse(
          response.invoked ? response.value : null,
        );
        const r = checked.success ? checked.data : null;
        if (
          r?.state === "already-configured" &&
          matchesEpisodeMonitoringReview(r, item) &&
          (item.operation !== "add-only" || r.seriesMonitored)
        ) {
          entries.push({
            ...base,
            outcome: "already-configured",
            seriesMonitored: r.seriesMonitored,
          });
          continue;
        }
        if (
          r?.state !== "episode-monitoring-review" ||
          r.proof !== ids[i] ||
          !matchesEpisodeMonitoringReview(r, item) ||
          (item.operation === "add-only" && !r.seriesMonitored)
        ) {
          entries.push({ ...base, outcome: "refused" });
          continue;
        }
        entries.push({
          ...base,
          outcome: "ready",
          seriesMonitored: r.seriesMonitored,
          episodes: r.episodes,
        });
      }
      const remaining = Math.max(0, Math.floor(expires - clock()));
      const confirmable =
        remaining > 0 && entries.some((e) => e.outcome === "ready");
      const reviewed = episodeMonitoringBatchReviewOutput.safeParse({
        state: "batch-review",
        batchRef,
        planDigest,
        expiresInMs: confirmable ? remaining : 0,
        confirmable,
        entries: confirmable
          ? entries
          : entries.map((e) =>
              e.outcome === "ready"
                ? { ...pickIdentity(e), outcome: "refused" }
                : e,
            ),
        authorization: "confirmation-required",
        searchRequested: false,
      });
      if (
        !reviewed.success ||
        !matchesEpisodeMonitoringBatchReview(reviewed.data, plan)
      )
        return denied;
      if (confirmable) {
        groups.set(batchRef, {
          principal: { ...principal },
          plan,
          entries,
          expires,
        });
        retained = true;
      }
      return reviewed.data;
    } finally {
      if (!retained) execution.discardBatchChildren(ids);
      busy.delete(principal.actor);
    }
  }
  async function execute(
    principal: Principal,
    raw: unknown,
    withCap: EpisodeMonitoringBatchAccess,
  ) {
    const q = episodeMonitoringBatchConfirmInput.safeParse(raw);
    if (!q.success || busy.has(principal.actor) || busy.size >= maxGroups)
      return denied;
    sweep();
    const group = groups.get(q.data.batchRef);
    if (
      !group ||
      !samePrincipal(principal, group.principal) ||
      q.data.planDigest !== episodeMonitoringBatchDigest(group.plan)
    )
      return denied;
    groups.delete(q.data.batchRef);
    busy.add(principal.actor);
    const plan = group.plan,
      ids = children(q.data.batchRef, plan),
      deadline = Math.min(group.expires, clock() + executionMs);
    const entries: BatchResult["entries"] = plan.items.map((e, i) => ({
      ...pickIdentity(e),
      operationId: ids[i]!,
      outcome: "not-attempted",
      searchRequested: false,
      download: "not-verified",
    }));
    const uncertain = {
      state: "needs-reconciliation" as const,
      batchRef: q.data.batchRef,
      planDigest: q.data.planDigest,
    };
    let started = false;
    try {
      for (const [i, item] of plan.items.entries()) {
        if (clock() >= deadline) break;
        const p = group.entries[i]!,
          out = entries[i]!;
        if (p.outcome === "not-attempted") break;
        if (p.outcome === "refused") {
          out.outcome = "refused";
          continue;
        }
        if (p.outcome === "already-configured") {
          const r = await access(
            principal,
            item,
            deadline,
            withCap,
            {
              batchRef: q.data.batchRef,
              planDigest: q.data.planDigest,
              childId: ids[i]!,
            },
            (cap) => execution.observeBatchConfigured(cap, item, ids[i]!),
          );
          out.outcome =
            r.invoked && r.value === true ? "already-configured" : "refused";
          continue;
        }
        const r = await access(
          principal,
          item,
          deadline,
          withCap,
          {
            batchRef: q.data.batchRef,
            planDigest: q.data.planDigest,
            childId: ids[i]!,
          },
          (cap) =>
            execution.executeBatchChild(cap, {
              source: item.source,
              proof: ids[i]!,
            }),
        );
        if (!r.invoked) {
          out.outcome = r.failed ? "error-before-dispatch" : "refused";
          continue;
        }
        started = true;
        const parsed = episodeMonitoringExecutionOutput.safeParse(r.value);
        if (parsed.success && parsed.data.state === "not-submitted") {
          out.outcome = "refused";
          continue;
        }
        if (
          parsed.success &&
          parsed.data.state === "journal-result" &&
          !("receipt" in parsed.data.result)
        ) {
          out.outcome =
            parsed.data.result.state === "unavailable"
              ? "error-before-dispatch"
              : "refused";
          continue;
        }
        const receipt =
          parsed.success &&
          parsed.data.state === "journal-result" &&
          "receipt" in parsed.data.result
            ? parsed.data.result.receipt
            : null;
        if (
          !receipt ||
          !sameIdentity(item, receipt) ||
          receipt.operationId !== out.operationId
        ) {
          out.outcome = "outcome-unknown";
          break;
        }
        if (receipt.state === "refused") {
          out.outcome = "refused";
          continue;
        }
        if (receipt.state === "change-observed") {
          out.outcome = "change-observed";
          continue;
        }
        out.outcome =
          receipt.state === "reported" ? "reported" : "outcome-unknown";
        break;
      }
      const result = episodeMonitoringBatchResult.safeParse({
        state: "batch-result",
        batchRef: q.data.batchRef,
        planDigest: q.data.planDigest,
        entries,
        transfer: "not-verified",
      });
      return result.success &&
        matchesEpisodeMonitoringBatchResult(result.data, plan, q.data.batchRef)
        ? result.data
        : started
          ? uncertain
          : denied;
    } catch {
      return started ? uncertain : denied;
    } finally {
      execution.discardBatchChildren(ids);
      busy.delete(principal.actor);
    }
  }
  async function readReceipts(
    principal: Principal,
    raw: unknown,
    withCap: EpisodeMonitoringBatchAccess,
  ) {
    const q = episodeMonitoringBatchReceiptInput.safeParse(raw);
    if (
      !q.success ||
      !samePrincipal(principal, principal) ||
      busy.has(principal.actor) ||
      busy.size >= maxGroups
    )
      return denied;
    busy.add(principal.actor);
    try {
      const { plan, batchRef } = q.data,
        deadline = clock() + reviewMs,
        ids = children(batchRef, plan);
      const entries = await (async () => {
        const rows = [];
        for (const [i, item] of plan.items.entries()) {
          const base = { ...pickIdentity(item), operationId: ids[i]! };
          const r = await access(
            principal,
            item,
            deadline,
            withCap,
            {
              batchRef,
              planDigest: episodeMonitoringBatchDigest(plan)!,
              childId: ids[i]!,
            },
            (cap) =>
              execution.readReceipt(
                cap,
                {
                  source: item.source,
                  operationId: ids[i]!,
                },
                ids[i]!,
              ),
          );
          const result = episodeMonitoringReceiptOutput.safeParse(
            r.invoked ? r.value : null,
          );
          if (
            result.success &&
            result.data.state === "episode-monitoring-receipt" &&
            sameIdentity(item, result.data.receipt) &&
            result.data.receipt.operationId === base.operationId
          )
            rows.push({
              ...base,
              state: "visible" as const,
              receipt: result.data.receipt,
            });
          else rows.push({ ...base, state: "not-visible" as const });
        }
        return rows;
      })();
      const result = episodeMonitoringBatchReceiptOutput.safeParse({
        state: "batch-receipts",
        batchRef,
        planDigest: episodeMonitoringBatchDigest(plan),
        entries,
        absence: "not-established",
      });
      return result.success &&
        matchesEpisodeMonitoringBatchReceipts(result.data, q.data)
        ? result.data
        : denied;
    } finally {
      busy.delete(principal.actor);
    }
  }
  function cancel(principal: Principal, raw: unknown) {
    const q = episodeMonitoringBatchConfirmInput.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    const g = groups.get(q.data.batchRef);
    if (
      !g ||
      !samePrincipal(principal, g.principal) ||
      q.data.planDigest !== episodeMonitoringBatchDigest(g.plan)
    )
      return denied;
    drop(q.data.batchRef);
    return { state: "batch-cancelled" as const, batchRef: q.data.batchRef };
  }
  function clearSource(sourceId: string) {
    for (const [id, g] of groups)
      if (g.plan.items.some((e) => e.source === sourceId)) drop(id);
  }
  return { prepare, execute, readReceipts, cancel, clearSource };
}
