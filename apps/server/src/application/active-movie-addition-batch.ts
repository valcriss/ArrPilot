import type { ProductionNativeAdditionCapability } from "./native-addition-credential.js";
import type { NativeGroupChildBinding } from "@arrpilot/database";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  createActiveMovieAdditionExecution,
  movieAdditionExecutionOutput,
  movieAdditionReceipt,
  movieAdditionReceiptOutput,
  movieAdditionReviewOutput,
  type MovieAdditionCapability,
} from "./active-movie-addition-execution.js";
import {
  matchesMovieAdditionBatchResult,
  maxMovieAdditionBatchSize,
  movieAdditionBatchChildId,
  movieAdditionBatchDigest,
  movieAdditionBatchInput,
  movieAdditionBatchResult,
  type MovieAdditionBatchInput,
} from "./radarr-movie-addition-batch-contract.js";
import { privateRadarrMoviePreparationInput } from "./private-radarr-movie-preparation.js";

const source = privateRadarrMoviePreparationInput.shape.source;
const id = z.int().positive().max(2147483647);
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const ref = z.uuidv4();
const denied = { state: "not-submitted" } as const;

const readyReview = movieAdditionReviewOutput.options[1]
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
    tmdbId: id,
    nativeMovieId: id,
  }),
  z.strictObject({
    outcome: z.enum(["refused", "not-attempted"]),
    source,
    tmdbId: id,
  }),
]);
type ReviewEntry = z.infer<typeof reviewEntry>;
export const movieAdditionBatchReviewOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z
    .strictObject({
      state: z.literal("batch-review"),
      batchRef: ref,
      planDigest: digest,
      expiresInMs: z.int().min(0).max(120000),
      confirmable: z.boolean(),
      entries: z.array(reviewEntry).min(2).max(maxMovieAdditionBatchSize),
      authorization: z.literal("confirmation-required"),
    })
    .refine(
      (v) =>
        v.confirmable === v.entries.some((row) => row.outcome === "ready") &&
        v.confirmable === v.expiresInMs > 0 &&
        new Set(v.entries.map((row) => row.source + ":" + row.tmdbId)).size ===
          v.entries.length,
    ),
]);
export const movieAdditionBatchConfirmInput = z.strictObject({
  batchRef: ref,
  planDigest: digest,
});
export const movieAdditionBatchExecutionOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({
    state: z.literal("needs-reconciliation"),
    batchRef: ref,
    planDigest: digest,
  }),
  movieAdditionBatchResult,
]);
export const movieAdditionBatchReceiptInput = z.strictObject({
  batchRef: ref,
  plan: movieAdditionBatchInput,
});
const snapshotEntry = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("not-visible"),
    source,
    tmdbId: id,
    operationId: ref,
  }),
  z
    .strictObject({
      state: z.literal("visible"),
      source,
      tmdbId: id,
      operationId: ref,
      receipt: movieAdditionReceipt,
    })
    .refine(
      (v) =>
        v.receipt.source === v.source &&
        v.receipt.tmdbId === v.tmdbId &&
        v.receipt.operationId === v.operationId,
    ),
]);
export const movieAdditionBatchReceiptOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({
    state: z.literal("batch-receipts"),
    batchRef: ref,
    planDigest: digest,
    entries: z.array(snapshotEntry).min(2).max(maxMovieAdditionBatchSize),
    absence: z.literal("not-established"),
  }),
]);

type Principal = Readonly<
  Pick<MovieAdditionCapability, "actor" | "scope" | "channel">
>;
export type MovieAdditionBatchAccess = <T>(
  source: string,
  work: (
    cap: MovieAdditionCapability | ProductionNativeAdditionCapability,
  ) => Promise<T>,
  groupChild: NativeGroupChildBinding,
) => Promise<T | null>;
type Execution = Pick<
  ReturnType<typeof createActiveMovieAdditionExecution>,
  | "prepareBatchChild"
  | "executeBatchChild"
  | "discardBatchChildren"
  | "observeBatchExisting"
  | "readReceipt"
>;
type Plan = MovieAdditionBatchInput;
type BatchResult = z.infer<typeof movieAdditionBatchResult>;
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
  tmdbId: entry.tmdbId,
});
function readyMatches(
  row: z.infer<typeof readyReview>,
  entry: Plan["items"][number],
) {
  const s = entry.selection,
    r = row.settings;
  return (
    row.source === entry.source &&
    row.tmdbId === entry.tmdbId &&
    r.profile.id === s.profileId &&
    r.folder.id === s.folderId &&
    r.tags.length === s.tagIds.length &&
    new Set(r.tags.map((t) => t.id)).size === s.tagIds.length &&
    r.tags.every((t) => s.tagIds.includes(t.id)) &&
    r.minimumAvailability === s.minimumAvailability &&
    r.mode === s.mode &&
    r.monitored === (s.mode !== "unmonitored") &&
    r.searchRequested === (s.mode === "automatic-search")
  );
}
export function matchesMovieAdditionBatchReview(raw: unknown, plan: unknown) {
  const checked = movieAdditionBatchReviewOutput.safeParse(raw),
    q = movieAdditionBatchInput.safeParse(plan);
  if (!checked.success || !q.success) return false;
  const r = checked.data;
  if (r.state === "not-submitted") return true;
  return (
    r.planDigest === movieAdditionBatchDigest(q.data) &&
    r.entries.length === q.data.items.length &&
    r.entries.every(
      (e, i) =>
        e.source === q.data.items[i]!.source &&
        e.tmdbId === q.data.items[i]!.tmdbId &&
        (e.outcome !== "ready" || readyMatches(e, q.data.items[i]!)),
    )
  );
}
export function matchesMovieAdditionBatchReceipts(
  raw: unknown,
  query: unknown,
) {
  const r = movieAdditionBatchReceiptOutput.safeParse(raw),
    q = movieAdditionBatchReceiptInput.safeParse(query);
  if (!r.success || !q.success) return false;
  if (r.data.state === "not-submitted") return true;
  const { plan, batchRef } = q.data,
    result = r.data;
  return (
    result.batchRef === batchRef &&
    result.planDigest === movieAdditionBatchDigest(plan) &&
    result.entries.length === plan.items.length &&
    result.entries.every(
      (e, i) =>
        e.source === plan.items[i]!.source &&
        e.tmdbId === plan.items[i]!.tmdbId &&
        e.operationId === movieAdditionBatchChildId(batchRef, plan, i),
    )
  );
}

/** Explicit one-use batch review, no new native write channel. Every ready
 * film is bound to an isolated child proof and the existing durable singleton
 * journal. Singleton public confirmation cannot access those child proofs.
 * Parent review is intentionally ephemeral; after restart, only read the
 * deterministic child receipts, never recreate or resend the batch. */
export function createActiveMovieAdditionBatch(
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
      movieAdditionBatchChildId(batchRef, plan, i)!,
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
    withCap: MovieAdditionBatchAccess,
    groupChild: NativeGroupChildBinding,
    work: (
      cap: MovieAdditionCapability | ProductionNativeAdditionCapability,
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
    withCap: MovieAdditionBatchAccess,
  ) {
    const q = movieAdditionBatchInput.safeParse(raw);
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
      planDigest = movieAdditionBatchDigest(plan)!;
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
          raw?.state === "movie-addition-existing" &&
          raw.source === entry.source &&
          raw.tmdbId === entry.tmdbId &&
          id.safeParse(raw.nativeMovieId).success
        ) {
          entries.push({
            ...base,
            outcome: "already-registered",
            nativeMovieId: raw.nativeMovieId,
          });
          continue;
        }
        const checked = movieAdditionReviewOutput.safeParse(raw);
        if (
          !checked.success ||
          checked.data.state !== "movie-addition-review" ||
          checked.data.proof !== ids[index]
        ) {
          entries.push({ ...base, outcome: "refused" });
          continue;
        }
        const { movie, settings } = checked.data;
        const ready = { ...base, outcome: "ready" as const, movie, settings };
        if (!readyMatches(ready, entry)) {
          entries.push({ ...base, outcome: "refused" });
          continue;
        }
        entries.push(ready);
      }
      const remaining = Math.max(0, Math.floor(expires - clock()));
      const confirmable =
        remaining > 0 && entries.some((e) => e.outcome === "ready");
      const reviewed = movieAdditionBatchReviewOutput.safeParse({
        state: "batch-review",
        batchRef,
        planDigest,
        expiresInMs: confirmable ? remaining : 0,
        confirmable,
        entries: confirmable
          ? entries
          : entries.map((e) =>
              e.outcome === "ready"
                ? { source: e.source, tmdbId: e.tmdbId, outcome: "refused" }
                : e,
            ),
        authorization: "confirmation-required",
      });
      if (
        !reviewed.success ||
        !matchesMovieAdditionBatchReview(reviewed.data, plan)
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
    withCap: MovieAdditionBatchAccess,
  ) {
    const q = movieAdditionBatchConfirmInput.safeParse(raw);
    if (!q.success || busy.has(principal.actor) || busy.size >= maxGroups)
      return denied;
    sweep();
    const group = groups.get(q.data.batchRef);
    if (
      !group ||
      !samePrincipal(principal, group.principal) ||
      q.data.planDigest !== movieAdditionBatchDigest(group.plan)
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
      nativeMovieId: null,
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
          if (!r.invoked || r.value !== preview.nativeMovieId) {
            output.outcome = "refused";
            continue;
          }
          output.outcome = "already-registered";
          output.nativeMovieId = preview.nativeMovieId;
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
        const parsed = movieAdditionExecutionOutput.safeParse(r.value);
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
          result?.tmdbId !== entry.tmdbId ||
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
          output.nativeMovieId = result.nativeMovieId;
          output.searchRequested = result.searchRequested;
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
      return matchesMovieAdditionBatchResult(result, plan, q.data.batchRef)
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
    const q = movieAdditionBatchConfirmInput.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    const group = groups.get(q.data.batchRef);
    if (
      !group ||
      !samePrincipal(principal, group.principal) ||
      q.data.planDigest !== movieAdditionBatchDigest(group.plan)
    )
      return denied;
    drop(q.data.batchRef);
    return { state: "batch-cancelled" as const, batchRef: q.data.batchRef };
  }

  async function readReceipts(
    principal: Principal,
    raw: unknown,
    withCap: MovieAdditionBatchAccess,
  ) {
    const q = movieAdditionBatchReceiptInput.safeParse(raw);
    if (
      !q.success ||
      !samePrincipal(principal, principal) ||
      busy.has(principal.actor) ||
      busy.size >= maxGroups
    )
      return denied;
    busy.add(principal.actor);
    const { plan, batchRef } = q.data,
      planDigest = movieAdditionBatchDigest(plan)!;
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
        const checked = movieAdditionReceiptOutput.safeParse(
          observed.invoked ? observed.value : null,
        );
        const receipt =
          checked.success && checked.data.state === "movie-addition-receipt"
            ? checked.data.receipt
            : null;
        if (
          receipt?.source === entry.source &&
          receipt.tmdbId === entry.tmdbId &&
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
      return matchesMovieAdditionBatchReceipts(snapshot, q.data)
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
