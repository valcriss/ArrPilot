import type { ProductionNativeAdditionCapability } from "./native-addition-credential.js";
import type { NativeGroupChildBinding } from "@arrpilot/database";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  createActiveSeriesAdditionExecution,
  seriesAdditionExecutionOutput,
  seriesAdditionReceipt,
  seriesAdditionReceiptOutput,
  seriesAdditionReviewOutput,
  type SeriesAdditionCapability,
} from "./active-series-addition-execution.js";
import {
  matchesSeriesAdditionBatchResult,
  maxSeriesAdditionBatchSize,
  seriesAdditionBatchChildId,
  seriesAdditionBatchDigest,
  seriesAdditionBatchInput,
  seriesAdditionBatchResult,
  type SeriesAdditionBatchInput,
} from "./sonarr-series-addition-batch-contract.js";
import { privateSonarrSeriesPreparationInput } from "./private-sonarr-series-preparation.js";

const source = privateSonarrSeriesPreparationInput.shape.source;
const id = z.int().positive().max(2147483647);
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const ref = z.uuidv4();
const denied = { state: "not-submitted" } as const;

const readyReview = seriesAdditionReviewOutput.options[1]
  .omit({
    state: true,
    proof: true,
    expiresInMs: true,
    authorization: true,
  })
  .extend({ outcome: z.literal("ready") });
const reviewEntry = z.discriminatedUnion("outcome", [
  readyReview,
  z.strictObject({
    outcome: z.literal("already-registered"),
    source,
    tvdbId: id,
    nativeSeriesId: id,
  }),
  z.strictObject({
    outcome: z.enum(["refused", "not-attempted"]),
    source,
    tvdbId: id,
  }),
]);
type ReviewEntry = z.infer<typeof reviewEntry>;
export const seriesAdditionBatchReviewOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z
    .strictObject({
      state: z.literal("batch-review"),
      batchRef: ref,
      planDigest: digest,
      expiresInMs: z.int().min(0).max(120000),
      confirmable: z.boolean(),
      entries: z.array(reviewEntry).min(2).max(maxSeriesAdditionBatchSize),
      authorization: z.literal("confirmation-required"),
    })
    .refine(
      (v) =>
        v.confirmable === v.entries.some((row) => row.outcome === "ready") &&
        v.confirmable === v.expiresInMs > 0 &&
        new Set(v.entries.map((row) => row.source + ":" + row.tvdbId)).size ===
          v.entries.length,
    ),
]);
export const seriesAdditionBatchConfirmInput = z.strictObject({
  batchRef: ref,
  planDigest: digest,
});
export const seriesAdditionBatchExecutionOutput = z.discriminatedUnion(
  "state",
  [
    z.strictObject({ state: z.literal("not-submitted") }),
    z.strictObject({
      state: z.literal("needs-reconciliation"),
      batchRef: ref,
      planDigest: digest,
    }),
    seriesAdditionBatchResult,
  ],
);
export const seriesAdditionBatchReceiptInput = z.strictObject({
  batchRef: ref,
  plan: seriesAdditionBatchInput,
});
const snapshotEntry = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("not-visible"),
    source,
    tvdbId: id,
    operationId: ref,
  }),
  z
    .strictObject({
      state: z.literal("visible"),
      source,
      tvdbId: id,
      operationId: ref,
      receipt: seriesAdditionReceipt,
    })
    .refine(
      (v) =>
        v.receipt.source === v.source &&
        v.receipt.tvdbId === v.tvdbId &&
        v.receipt.operationId === v.operationId,
    ),
]);
export const seriesAdditionBatchReceiptOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({
    state: z.literal("batch-receipts"),
    batchRef: ref,
    planDigest: digest,
    entries: z.array(snapshotEntry).min(2).max(maxSeriesAdditionBatchSize),
    absence: z.literal("not-established"),
  }),
]);

type Principal = Readonly<
  Pick<SeriesAdditionCapability, "actor" | "scope" | "channel">
>;
export type SeriesAdditionBatchAccess = <T>(
  source: string,
  work: (
    cap: SeriesAdditionCapability | ProductionNativeAdditionCapability,
  ) => Promise<T>,
  groupChild: NativeGroupChildBinding,
) => Promise<T | null>;
type Execution = Pick<
  ReturnType<typeof createActiveSeriesAdditionExecution>,
  | "prepareBatchChild"
  | "executeBatchChild"
  | "discardBatchChildren"
  | "observeBatchExisting"
  | "readReceipt"
>;
type Plan = SeriesAdditionBatchInput;
type BatchResult = z.infer<typeof seriesAdditionBatchResult>;
const reviewMs = 60000,
  proofMs = 120000,
  executeMs = 60000,
  maxGroups = 2;

function samePrincipal(a: Principal, b: Principal) {
  return (
    !!a.actor &&
    !!a.scope &&
    a.actor === b.actor &&
    a.scope === b.scope &&
    a.channel === b.channel
  );
}
const itemIdentity = (entry: Plan["items"][number]) => ({
  source: entry.source,
  tvdbId: entry.tvdbId,
});
function readyMatches(
  row: z.infer<typeof readyReview>,
  entry: Plan["items"][number],
) {
  const s = entry.selection,
    r = row.settings;
  return (
    row.source === entry.source &&
    row.tvdbId === entry.tvdbId &&
    r.profile.id === s.profileId &&
    r.folder.id === s.folderId &&
    r.tags.length === s.tagIds.length &&
    new Set(r.tags.map((t) => t.id)).size === s.tagIds.length &&
    r.tags.every((t) => s.tagIds.includes(t.id)) &&
    r.seriesType === s.seriesType &&
    r.seasonFolder === s.seasonFolder &&
    r.mode === "unmonitored" &&
    s.seasonSelection.kind === "none" &&
    !s.includeSpecials &&
    !s.futureSeasons &&
    r.monitored === false &&
    r.futureSeasons === false &&
    r.searchRequested === false &&
    r.seasons.length > 0 &&
    new Set(r.seasons.map((season) => season.seasonNumber)).size ===
      r.seasons.length
  );
}
export function matchesSeriesAdditionBatchReview(raw: unknown, plan: unknown) {
  const checked = seriesAdditionBatchReviewOutput.safeParse(raw),
    q = seriesAdditionBatchInput.safeParse(plan);
  if (!checked.success || !q.success) return false;
  const r = checked.data;
  if (r.state === "not-submitted") return true;
  return (
    r.planDigest === seriesAdditionBatchDigest(q.data) &&
    r.entries.length === q.data.items.length &&
    r.entries.every(
      (e, i) =>
        e.source === q.data.items[i]!.source &&
        e.tvdbId === q.data.items[i]!.tvdbId &&
        (e.outcome !== "ready" || readyMatches(e, q.data.items[i]!)),
    )
  );
}
export function matchesSeriesAdditionBatchReceipts(
  raw: unknown,
  query: unknown,
) {
  const r = seriesAdditionBatchReceiptOutput.safeParse(raw),
    q = seriesAdditionBatchReceiptInput.safeParse(query);
  if (!r.success || !q.success) return false;
  if (r.data.state === "not-submitted") return true;
  const { plan, batchRef } = q.data,
    result = r.data;
  return (
    result.batchRef === batchRef &&
    result.planDigest === seriesAdditionBatchDigest(plan) &&
    result.entries.length === plan.items.length &&
    result.entries.every(
      (e, i) =>
        e.source === plan.items[i]!.source &&
        e.tvdbId === plan.items[i]!.tvdbId &&
        e.operationId === seriesAdditionBatchChildId(batchRef, plan, i),
    )
  );
}

/** Explicit one-use batch review, no new native write channel. Every ready
 * series is bound to an isolated child proof and the existing durable singleton
 * journal. Singleton public confirmation cannot access those child proofs.
 * Parent review is intentionally ephemeral; after restart, only read the
 * deterministic child receipts, never recreate or resend the batch. */
export function createActiveSeriesAdditionBatch(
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
  function children(batchRef: string, plan: Plan) {
    return plan.items.map((_, i) =>
      seriesAdditionBatchChildId(batchRef, plan, i)!,
    );
  }
  function drop(batchRef: string) {
    const group = groups.get(batchRef);
    if (group) execution.discardBatchChildren(children(batchRef, group.plan));
    groups.delete(batchRef);
  }
  function sweep() {
    for (const [key, g] of groups) if (clock() >= g.expires) drop(key);
  }
  async function access<T>(
    principal: Principal,
    entry: Plan["items"][number],
    deadline: number,
    withCap: SeriesAdditionBatchAccess,
    groupChild: NativeGroupChildBinding,
    work: (
      cap: SeriesAdditionCapability | ProductionNativeAdditionCapability,
    ) => Promise<T>,
  ) {
    if (clock() >= deadline)
      return { invoked: false, failed: false, value: null };
    let invoked = false;
    try {
      const value = await withCap(
        entry.source,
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
    withCap: SeriesAdditionBatchAccess,
  ) {
    const q = seriesAdditionBatchInput.safeParse(raw);
    if (
      !q.success ||
      !samePrincipal(principal, principal) ||
      busy.has(principal.actor) ||
      busy.size >= maxGroups
    )
      return denied;
    sweep();
    // Editing a plan cancels its previously outstanding review.
    for (const [key, g] of groups)
      if (samePrincipal(principal, g.principal)) drop(key);
    if (groups.size + busy.size >= maxGroups) return denied;
    busy.add(principal.actor);
    const plan = q.data,
      batchRef = randomUUID(),
      planDigest = seriesAdditionBatchDigest(plan)!;
    const started = clock(),
      deadline = started + reviewMs,
      expires = started + proofMs;
    const entries: ReviewEntry[] = [];
    const ids = children(batchRef, plan);
    let retained = false;
    try {
      for (const [index, entry] of plan.items.entries()) {
        const base = itemIdentity(entry);
        if (clock() >= deadline) {
          entries.push({ ...base, outcome: "not-attempted" });
          continue;
        }
        const response = await access(
          principal,
          entry,
          deadline,
          withCap,
          { batchRef, planDigest, childId: ids[index]! },
          (cap) => execution.prepareBatchChild(cap, entry, ids[index]!),
        );
        const raw = response.invoked ? response.value : null;
        if (
          raw?.state === "series-addition-existing" &&
          raw.source === entry.source &&
          raw.tvdbId === entry.tvdbId &&
          id.safeParse(raw.nativeSeriesId).success
        ) {
          entries.push({
            ...base,
            outcome: "already-registered",
            nativeSeriesId: raw.nativeSeriesId,
          });
          continue;
        }
        const checked = seriesAdditionReviewOutput.safeParse(raw);
        if (
          !checked.success ||
          checked.data.state !== "series-addition-review" ||
          checked.data.proof !== ids[index]
        ) {
          entries.push({ ...base, outcome: "refused" });
          continue;
        }
        const { series, settings } = checked.data;
        const ready = { ...base, outcome: "ready" as const, series, settings };
        if (!readyMatches(ready, entry)) {
          entries.push({ ...base, outcome: "refused" });
          continue;
        }
        entries.push(ready);
      }
      const remaining = Math.max(0, Math.floor(expires - clock()));
      const confirmable =
        remaining > 0 && entries.some((e) => e.outcome === "ready");
      const reviewed = seriesAdditionBatchReviewOutput.safeParse({
        state: "batch-review",
        batchRef,
        planDigest,
        expiresInMs: confirmable ? remaining : 0,
        confirmable,
        entries: confirmable
          ? entries
          : entries.map((e) =>
              e.outcome === "ready"
                ? { source: e.source, tvdbId: e.tvdbId, outcome: "refused" }
                : e,
            ),
        authorization: "confirmation-required",
      });
      if (
        !reviewed.success ||
        !matchesSeriesAdditionBatchReview(reviewed.data, plan)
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
    withCap: SeriesAdditionBatchAccess,
  ) {
    const q = seriesAdditionBatchConfirmInput.safeParse(raw);
    if (!q.success || busy.has(principal.actor) || busy.size >= maxGroups)
      return denied;
    sweep();
    const group = groups.get(q.data.batchRef);
    if (
      !group ||
      !samePrincipal(principal, group.principal) ||
      q.data.planDigest !== seriesAdditionBatchDigest(group.plan)
    )
      return denied;
    // Consume before first await. Repeated or concurrent submissions cannot
    // use either the parent proof or a public singleton endpoint.
    groups.delete(q.data.batchRef);
    busy.add(principal.actor);
    const plan = group.plan,
      ids = children(q.data.batchRef, plan);
    const entries: BatchResult["entries"] = plan.items.map((e, i) => ({
      ...itemIdentity(e),
      operationId: ids[i]!,
      outcome: "not-attempted",
      nativeSeriesId: null,
      searchRequested: false,
      download: "not-verified",
    }));
    const deadline = Math.min(group.expires, clock() + executeMs);
    const uncertain = {
      state: "needs-reconciliation" as const,
      batchRef: q.data.batchRef,
      planDigest: q.data.planDigest,
    };
    let started = false;
    try {
      for (const [index, entry] of plan.items.entries()) {
        if (clock() >= deadline) break;
        const preview = group.entries[index]!,
          output = entries[index]!;
        if (preview.outcome === "not-attempted") break;
        if (preview.outcome === "refused") {
          output.outcome = "refused";
          continue;
        }
        if (preview.outcome === "already-registered") {
          const r = await access(
            principal,
            entry,
            deadline,
            withCap,
            {
              batchRef: q.data.batchRef,
              planDigest: q.data.planDigest,
              childId: ids[index]!,
            },
            (cap) => execution.observeBatchExisting(cap, entry, ids[index]!),
          );
          if (!r.invoked || r.value !== preview.nativeSeriesId) {
            output.outcome = "refused";
            continue;
          }
          output.outcome = "already-registered";
          output.nativeSeriesId = preview.nativeSeriesId;
          continue;
        }
        const r = await access(
          principal,
          entry,
          deadline,
          withCap,
          {
            batchRef: q.data.batchRef,
            planDigest: q.data.planDigest,
            childId: ids[index]!,
          },
          (cap) =>
            execution.executeBatchChild(cap, {
              source: entry.source,
              proof: ids[index]!,
            }),
        );
        if (!r.invoked) {
          output.outcome = r.failed ? "error-before-dispatch" : "refused";
          continue;
        }
        started = true;
        const parsed = seriesAdditionExecutionOutput.safeParse(r.value);
        if (parsed.success && parsed.data.state === "not-submitted") {
          output.outcome = "refused";
          continue;
        }
        const result =
          parsed.success &&
          parsed.data.state === "journal-result" &&
          "receipt" in parsed.data.result
            ? parsed.data.result.receipt
            : null;
        if (
          result?.source !== entry.source ||
          result?.tvdbId !== entry.tvdbId ||
          result?.operationId !== output.operationId
        ) {
          output.outcome = "outcome-unknown";
          break;
        }
        if (result.state === "refused") {
          output.outcome = "refused";
          continue;
        }
        if (
          result.state === "accepted" ||
          result.state === "registration-observed"
        ) {
          output.outcome = result.state;
          output.nativeSeriesId = result.nativeSeriesId;
          output.searchRequested = false;
          continue;
        }
        output.outcome = "outcome-unknown";
        break;
      }
      const result = {
        state: "batch-result" as const,
        batchRef: q.data.batchRef,
        planDigest: q.data.planDigest,
        entries,
        fileEvidence: "not-checked" as const,
        transfer: "not-verified" as const,
      };
      return matchesSeriesAdditionBatchResult(result, plan, q.data.batchRef)
        ? result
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

  function cancel(principal: Principal, raw: unknown) {
    const q = seriesAdditionBatchConfirmInput.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    const group = groups.get(q.data.batchRef);
    if (
      !group ||
      !samePrincipal(principal, group.principal) ||
      q.data.planDigest !== seriesAdditionBatchDigest(group.plan)
    )
      return denied;
    drop(q.data.batchRef);
    return { state: "batch-cancelled" as const, batchRef: q.data.batchRef };
  }

  async function readReceipts(
    principal: Principal,
    raw: unknown,
    withCap: SeriesAdditionBatchAccess,
  ) {
    const q = seriesAdditionBatchReceiptInput.safeParse(raw);
    if (
      !q.success ||
      !samePrincipal(principal, principal) ||
      busy.has(principal.actor) ||
      busy.size >= maxGroups
    )
      return denied;
    busy.add(principal.actor);
    const { plan, batchRef } = q.data,
      planDigest = seriesAdditionBatchDigest(plan)!;
    const ids = children(batchRef, plan),
      deadline = clock() + reviewMs;
    const entries: z.infer<typeof snapshotEntry>[] = [];
    try {
      for (const [i, entry] of plan.items.entries()) {
        const base = { ...itemIdentity(entry), operationId: ids[i]! };
        const observed = await access(
          principal,
          entry,
          deadline,
          withCap,
          { batchRef, planDigest, childId: ids[i]! },
          (cap) =>
            execution.readReceipt(
              cap,
              {
                source: entry.source,
                operationId: ids[i]!,
              },
              ids[i]!,
            ),
        );
        const checked = seriesAdditionReceiptOutput.safeParse(
          observed.invoked ? observed.value : null,
        );
        const receipt =
          checked.success && checked.data.state === "series-addition-receipt"
            ? checked.data.receipt
            : null;
        if (
          receipt?.source === entry.source &&
          receipt.tvdbId === entry.tvdbId &&
          receipt.operationId === base.operationId
        )
          entries.push({ ...base, state: "visible", receipt });
        else entries.push({ ...base, state: "not-visible" });
      }
      const snapshot = {
        state: "batch-receipts" as const,
        batchRef,
        planDigest,
        entries,
        absence: "not-established" as const,
      };
      return matchesSeriesAdditionBatchReceipts(snapshot, q.data)
        ? snapshot
        : denied;
    } finally {
      busy.delete(principal.actor);
    }
  }
  return {
    prepare,
    execute,
    readReceipts,
    cancel,
    clearSource(sourceId: string) {
      for (const [key, g] of groups)
        if (g.plan.items.some((e) => e.source === sourceId)) drop(key);
    },
  };
}
