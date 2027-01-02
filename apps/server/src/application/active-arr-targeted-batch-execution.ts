import { customCommandWebProof } from "./custom-web-action-policy.js";
import { createHash } from "node:crypto";
import { z } from "zod";
import type {
  CommandTarget,
  NativeTargetedBatchContext,
  ProductionNativeTargetedBatchAuthority,
} from "@arrpilot/database";
import { nativeCommandAccess } from "./native-command-access.js";
import type { createTargetedSearchExecution } from "./active-arr-targeted-search-execution.js";
import type { createPrivateRead } from "./private-arr-draft-inspection.js";
import { createActiveArrTargetedSearchAttempt } from "./active-arr-targeted-search-attempt.js";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import {
  privateWantedInput,
  privateWantedOutput,
  matchesPrivateWantedPage,
} from "./private-arr-wanted.js";
import { wantedTargetKey } from "./private-targeted-search-plan.js";
import { privateCommandReceipt } from "./private-command-journal.js";

type Options = Parameters<typeof createTargetedSearchExecution>[0];
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];
type Attempt = ReturnType<typeof createActiveArrTargetedSearchAttempt>;
type NativeBatchDispatch = Readonly<{
  mintChild: (
    context: NativeTargetedBatchContext,
  ) => Promise<ProductionNativeTargetedBatchAuthority | null>;
  expectedPlanDigest: string;
}>;
export const targetedBatchExecuteQuery = privateWantedInput.refine(
  (q) =>
    q.mode === "missing" &&
    q.monitored &&
    q.triage === true &&
    (q.selection?.length ?? 0) >= 2 &&
    (q.selection?.length ?? 0) <= 25 &&
    q.targetedSearch?.stage === "confirm",
);
const entry = z.strictObject({
  target: isolatedReleaseTarget,
  operationId: z.uuidv4(),
  outcome: z.enum([
    "accepted",
    "rejected",
    "outcome-unknown",
    "not-attempted",
    "skipped",
    "not-submitted",
  ]),
  nativeCommandId: z.int().positive().max(2147483647).optional(),
});
export const targetedBatchOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({
    state: z.literal("batch-result"),
    source: privateWantedInput.shape.source,
    batchRef: z.uuidv4(),
    entries: z.array(entry).min(2).max(25),
    transfer: z.literal("not-checked"),
    file: z.literal("not-checked"),
  }),
]);
type Entry = z.infer<typeof entry>;
/** Internal deterministic child identity, tied to this exact confirmed
 * batch and ordered target. It is not a new authorization or approval. */
export function targetedBatchChildId(
  ref: string,
  source: string,
  index: number,
  target: CommandTarget,
) {
  const bytes = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-targeted-search-batch-v1",
        ref,
        source,
        index,
        wantedTargetKey(target),
      ]),
    )
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = bytes.toString("hex");
  return (
    h.slice(0, 8) +
    "-" +
    h.slice(8, 12) +
    "-" +
    h.slice(12, 16) +
    "-" +
    h.slice(16, 20) +
    "-" +
    h.slice(20)
  );
}
export function nativeTargetedBatchPlanDigest(
  actor: string,
  binding: { id: string; revision: string; writeEpoch: string },
  ref: string,
  items: readonly {
    target: CommandTarget;
    qualityProfileId: number | null;
    lastSearchAt: string | null;
  }[],
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-native-targeted-batch-plan-v1",
        actor,
        binding.id,
        binding.revision,
        binding.writeEpoch,
        ref,
        items.map((x) => [
          wantedTargetKey(x.target),
          x.qualityProfileId,
          x.lastSearchAt,
        ]),
      ]),
    )
    .digest("hex");
}
/** Internal batch composition. Each target has to pass a new singleton
 * observation before its durable reservation and again after admission.
 * No arbitrary native command or automatic resumption is possible. */
export function createTargetedSearchBatchExecution(
  { approval, store, openEnvelope, inspectWanted, commandConnect }: Options,
  dispatchTargeted: Attempt = createActiveArrTargetedSearchAttempt({
    approval,
    store,
    openEnvelope,
    ...(commandConnect ? { connect: commandConnect } : {}),
  }),
  clock = () => performance.now(),
) {
  return async (
    actor: string,
    scope: string,
    raw: unknown,
    channel: "web" | "mcp",
    permission: Permission,
    nativeBatch?: NativeBatchDispatch,
  ) => {
    const denied = { state: "not-submitted" } as const;
    const parsed = targetedBatchExecuteQuery.safeParse(raw);
    if (
      !parsed.success ||
      !scope ||
      !parsed.data.selection ||
      parsed.data.targetedSearch?.stage !== "confirm"
    )
      return denied;
    const query = parsed.data,
      targets = parsed.data.selection,
      ref = parsed.data.targetedSearch.preparationRef;
    const access = nativeCommandAccess(
      store,
      permission.productionCommandAuthority,
    );
    if (permission.productionCommandAuthority !== undefined) {
      if (
        !nativeBatch ||
        channel !== "mcp" ||
        permission.customRead ||
        !access?.hasBinding ||
        access.context?.stage !== "review" ||
        access.identity.actor !== actor ||
        access.identity.source !== query.source
      )
        return denied;
    } else if (nativeBatch) return denied;
    const custom = customCommandWebProof(
      permission.customRead,
      channel,
      "targeted-search",
    );
    if (custom === null) return denied;
    const pin = approval.find(query.source);
    if (!pin) return denied;
    const digest = Buffer.from(pin.keySha256, "hex");
    // Keep the existing interactive Web budget. Production MCP groups must
    // also admit each child under a live OAuth credential, durable SQLite
    // reservation and fresh TLS evidence. Use the same bounded minute-scale
    // aggregate budget as other MCP groups, without extending any native
    // call, per-child authorization, quota, or unconfirmed receipt boundary.
    const budget = nativeBatch ? 60000 : 18000;
    const deadline = clock() + budget;
    const signal = AbortSignal.any([
      permission.signal,
      AbortSignal.timeout(budget),
    ]);
    const entries: Entry[] = targets.map((target, index) => ({
      target,
      operationId: targetedBatchChildId(ref, query.source, index, target),
      outcome: "not-attempted",
    }));
    const result = () => ({
      state: "batch-result" as const,
      source: query.source,
      batchRef: ref,
      entries,
      transfer: "not-checked" as const,
      file: "not-checked" as const,
    });
    let admittedGroup = false;
    try {
      const currentBinding = () =>
        access
          ? access.binding(
              actor,
              query.source,
              pin.baseUrl,
              pin.address,
              digest,
              "targeted-search",
              openEnvelope,
            )
          : store.readActiveArrWriteBinding(
              actor,
              query.source,
              pin.baseUrl,
              pin.address,
              digest,
              openEnvelope,
              ...(custom ? ([custom] as const) : []),
            );
      if (signal.aborted || !(await permission.stillSignedIn())) return denied;
      const binding = await currentBinding();
      if (!binding || binding.id !== query.source) return denied;
      const guard = async () => {
        if (
          signal.aborted ||
          clock() >= deadline ||
          !(await permission.stillSignedIn())
        )
          return false;
        const fresh = await currentBinding();
        return (
          fresh?.id === binding.id &&
          fresh.revision === binding.revision &&
          fresh.writeEpoch === binding.writeEpoch &&
          fresh.kind === binding.kind &&
          fresh.baseUrl === binding.baseUrl &&
          !signal.aborted &&
          clock() < deadline
        );
      };
      const scoped = {
        ...permission,
        signal,
        selectionScope: scope,
        planPreferences: true as const,
        planWriteEpoch: binding.writeEpoch,
      };
      const readPlan = async (q: typeof query, consume = false) => {
        const r = privateWantedOutput.safeParse(
          await inspectWanted(actor, q, {
            ...scoped,
            ...(consume ? { targetedExecutionReview: true } : {}),
          }),
        );
        return r.success &&
          r.data.state === "observed" &&
          matchesPrivateWantedPage(r.data, q)
          ? r.data.targetedSearchPlan
          : null;
      };
      const initial = await readPlan(query, true);
      if (
        initial?.state !== "confirmed-preview" ||
        initial.preparationRef !== ref ||
        initial.personalExclusions !== "owner-observed" ||
        initial.queueCoverage !== "complete-identities" ||
        initial.items.length !== targets.length ||
        initial.items.some(
          (x, i) =>
            wantedTargetKey(x.target) !== wantedTargetKey(targets[i]!) ||
            x.personalExclusion !== "none" ||
            x.reasons.length !== 0 ||
            x.qualityProfileId === null,
        ) ||
        !(await guard())
      )
        return denied;
      const planDigest = nativeTargetedBatchPlanDigest(
        actor,
        binding,
        ref,
        initial.items,
      );
      if (nativeBatch && nativeBatch.expectedPlanDigest !== planDigest)
        return denied;
      admittedGroup = true;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]!,
          expected = initial.items[i]!;
        if (!(await guard())) break;
        const q = {
          ...query,
          selection: [e.target],
          targetedSearch: { stage: "prepare" as const },
        };
        const match = (candidate: (typeof initial.items)[number] | undefined) =>
          candidate !== undefined &&
          wantedTargetKey(candidate.target) === wantedTargetKey(e.target) &&
          candidate.personalExclusion === "none" &&
          candidate.qualityProfileId === expected.qualityProfileId &&
          candidate.lastSearchAt === expected.lastSearchAt;
        const before = await readPlan(q);
        if (!(await guard())) break;
        if (
          before?.state !== "prepared" ||
          before.queueCoverage !== "complete-identities" ||
          before.personalExclusions !== "owner-observed" ||
          before.items.length !== 1 ||
          !match(before.items[0]) ||
          before.items[0]!.reasons.length !== 0
        ) {
          e.outcome = "skipped";
          continue;
        }
        // Mark uncertain before entering the durable adapter so an exception
        // or lost response can never masquerade as an unsubmitted command.
        const child = nativeBatch
          ? await nativeBatch.mintChild({
              stage: "child",
              batchRef: ref,
              planDigest,
              childId: e.operationId,
              position: i + 1,
              size: entries.length,
              target: e.target,
            })
          : undefined;
        if (nativeBatch && !child) break;
        if (!(await guard())) break;
        e.outcome = "outcome-unknown";
        const r = await dispatchTargeted(
          actor,
          {
            sourceId: binding.id,
            revision: binding.revision,
            writeEpoch: binding.writeEpoch,
            operationId: e.operationId,
            channel,
            target: e.target,
            batch: { reference: ref, position: i + 1, size: entries.length },
          },
          {
            signal,
            stillAuthorized: guard,
            ...(custom ? { customCommand: custom } : {}),
            ...(child ? { productionAuthority: child } : {}),
            beforeDispatch: async () => {
              if (!(await guard())) return false;
              const p = await readPlan(q),
                item = p?.items[0];
              return (
                p?.state === "blocked" &&
                p.queueCoverage === "complete-identities" &&
                p.personalExclusions === "owner-observed" &&
                p.items.length === 1 &&
                match(item) &&
                item!.localConflict === "own-unresolved" &&
                item!.reasons.length === 1 &&
                item!.reasons[0] === "own-command-unresolved" &&
                (await guard())
              );
            },
          },
        );
        if (r.state === "not-submitted") {
          e.outcome = "not-submitted";
          break;
        }
        if (r.state !== "journal-result") break;
        if (r.result.state === "target-unresolved") {
          e.outcome = "skipped";
          continue;
        }
        if (r.result.state !== "recorded" && r.result.state !== "replayed")
          break;
        const v = privateCommandReceipt.safeParse(r.result.receipt);
        if (
          !v.success ||
          v.data.operationId !== e.operationId ||
          v.data.sourceId !== binding.id ||
          v.data.operation !== "targeted-search" ||
          v.data.channel !== channel ||
          v.data.batch?.reference !== ref ||
          v.data.batch?.position !== i + 1 ||
          v.data.batch?.size !== entries.length ||
          wantedTargetKey(v.data.target) !== wantedTargetKey(e.target)
        )
          break;
        if (v.data.state === "accepted" && v.data.nativeCommandId !== null) {
          e.outcome = "accepted";
          e.nativeCommandId = v.data.nativeCommandId;
        } else if (v.data.state === "rejected") e.outcome = "rejected";
        else if (v.data.state === "cancelled-before-dispatch") {
          e.outcome = "not-submitted";
          break;
        } else break;
      }
      return result();
    } catch {
      return admittedGroup ? result() : denied;
    } finally {
      digest.fill(0);
    }
  };
}
