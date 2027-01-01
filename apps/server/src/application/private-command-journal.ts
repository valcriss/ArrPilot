import { z } from "zod";
import type {
  acquireStartupDatabase,
  CustomSourceReadAuthorization,
} from "@arrpilot/database";

type Store = Pick<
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
      "readOwnedCommandJournal"
    >
  >;
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const operationId = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
  );
const mediaId = z.number().int().min(1).max(2147483647);
const timestamp = z.iso.datetime();
const state = z.enum([
  "reserved",
  "dispatching",
  "accepted",
  "rejected",
  "outcome-unknown",
  "cancelled-before-dispatch",
]);
const reason = z.enum([
  "confirmed-intent",
  "dispatch-intent",
  "adapter-accepted",
  "adapter-rejected",
  "ambiguous-response",
  "startup-interrupted",
  "authorization-changed",
  "restored-uncertain",
  "actor-cancelled",
  "startup-reservation",
]);
export const commandJournalCursor = z.strictObject({
  createdAtMs: z.number().int().min(1).max(8_640_000_000_000_000),
  operationId,
});
export const commandJournalOperation = z.enum([
  "release-grab",
  "targeted-search",
]);
export const commandJournalSummaryDays = z.literal([7, 30, 90, 365, 730]);
export const commandBatchLink = z
  .strictObject({
    reference: operationId,
    position: z.int().min(1).max(25),
    size: z.int().min(2).max(25),
  })
  .refine((b) => b.position <= b.size);
export const privateCommandJournalInput = z
  .strictObject({
    source,
    after: commandJournalCursor.optional(),
    operation: commandJournalOperation.optional(),
    summaryDays: commandJournalSummaryDays.optional(),
    batchRef: operationId.optional(),
  })
  .refine(
    (q) =>
      !q.batchRef ||
      (q.summaryDays === undefined &&
        (q.operation === undefined || q.operation === "targeted-search")),
  );
export const privateCommandReceipt = z
  .strictObject({
    operationId,
    sourceId: source,
    sourceBinding: z
      .enum(["unknown", "changed", "current-activation"])
      .optional(),
    operation: z.enum(["release-grab", "targeted-search"]),
    channel: z.enum(["web", "mcp", "scheduler"]),
    schedulerRunId: operationId.optional(),
    target: z.discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("film"),
        movieId: mediaId,
        tmdbId: mediaId,
      }),
      z.strictObject({
        kind: z.literal("episode"),
        seriesId: mediaId,
        episodeId: mediaId,
        seasonNumber: z.number().int().min(0).max(9999),
        episodeNumber: z.number().int().min(1).max(9999),
      }),
    ]),
    state,
    reason,
    createdAt: timestamp,
    updatedAt: timestamp,
    dispatchAdmittedAt: timestamp.nullable(),
    nativeCommandId: mediaId.nullable(),
    batch: commandBatchLink.optional(),
    reconciliation: z
      .strictObject({
        status: z.enum(["completed", "failed", "aborted", "cancelled"]),
        queuedAt: timestamp,
        observedAt: timestamp,
        recordedAt: timestamp,
        evidence: z.literal("current-activation-terminal-native-command"),
      })
      .optional(),
    transfer: z.literal("not-checked"),
    file: z.literal("not-checked"),
    events: z
      .array(
        z.strictObject({
          sequence: z.number().int().positive(),
          state,
          reason,
          origin: z.enum(["actor", "scheduler", "adapter", "system"]),
          observedAt: timestamp,
        }),
      )
      .min(1)
      .max(3),
  })
  .refine((value) => {
    if (
      (value.channel === "scheduler") !==
        (value.schedulerRunId !== undefined) ||
      (value.channel === "scheduler" &&
        (value.operation !== "targeted-search" ||
          value.batch !== undefined ||
          value.sourceBinding === undefined ||
          value.sourceBinding === "unknown" ||
          value.events.some(
            (e) =>
              ["reserved", "dispatching"].includes(e.state) &&
              e.origin !== "scheduler",
          ))) ||
      (value.channel !== "scheduler" &&
        value.events.some((e) => e.origin === "scheduler"))
    )
      return false;
    if (
      value.batch &&
      (value.operation !== "targeted-search" ||
        value.batch.reference === value.operationId ||
        value.sourceBinding === undefined ||
        value.sourceBinding === "unknown")
    )
      return false;
    if (!value.reconciliation) return true;
    const r = value.reconciliation;
    return (
      value.state === "accepted" &&
      value.operation === "targeted-search" &&
      value.nativeCommandId !== null &&
      value.dispatchAdmittedAt !== null &&
      value.sourceBinding !== undefined &&
      value.sourceBinding !== "unknown" &&
      Date.parse(r.queuedAt) >= Date.parse(value.dispatchAdmittedAt) - 120000 &&
      Date.parse(r.queuedAt) <= Date.parse(value.updatedAt) + 120000 &&
      Date.parse(r.observedAt) >= Date.parse(value.updatedAt) &&
      Date.parse(r.recordedAt) >= Date.parse(r.observedAt)
    );
  });
const binding = z.enum(["unknown", "changed", "current-activation"]);
const count = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
const counts = z.strictObject({
  total: count,
  dispatchAdmitted: count,
  states: z.record(state, count),
  sourceBindings: z.record(binding, count),
});
type Counts = z.infer<typeof counts>;
const validCounts = (c: Counts) =>
  c.dispatchAdmitted <=
    c.total - c.states.reserved - c.states["cancelled-before-dispatch"] &&
  c.dispatchAdmitted >= c.states.accepted + c.states.rejected &&
  Object.values(c.states).reduce((a, b) => a + b, 0) === c.total &&
  Object.values(c.sourceBindings).reduce((a, b) => a + b, 0) === c.total;
const period = z.string().regex(/^\d{4}-\d{2}(?:-\d{2})?$/u);
export const privateCommandJournalSummary = counts
  .extend({
    scope: z.literal("owned-source-intents-created-in-window"),
    operation: z.enum(["all", "release-grab", "targeted-search"]),
    days: commandJournalSummaryDays,
    from: timestamp,
    through: timestamp,
    grouping: z.enum(["day", "month"]),
    buckets: z.array(counts.extend({ period })).max(91),
    transfer: z.literal("not-checked"),
    file: z.literal("not-checked"),
  })
  .refine((value) => {
    const from = Date.parse(value.from),
      through = Date.parse(value.through);
    if (
      !validCounts(value) ||
      from < 1 ||
      through - from !== Math.min(value.days * 86_400_000, through - 1) ||
      value.grouping !== (value.days <= 90 ? "day" : "month") ||
      value.buckets.length > (value.grouping === "day" ? 91 : 25)
    )
      return false;
    const pattern = value.grouping === "day" ? 10 : 7;
    const lower = value.from.slice(0, pattern),
      upper = value.through.slice(0, pattern);
    let prev = "";
    for (const b of value.buckets) {
      if (
        !validCounts(b) ||
        b.total === 0 ||
        b.period.length !== pattern ||
        b.period < lower ||
        b.period > upper ||
        b.period <= prev
      )
        return false;
      const parsed = Date.parse(
        b.period + (pattern === 7 ? "-01" : "") + "T00:00:00.000Z",
      );
      if (
        !Number.isFinite(parsed) ||
        new Date(parsed).toISOString().slice(0, pattern) !== b.period
      )
        return false;
      prev = b.period;
    }
    return (
      value.buckets.reduce((a, b) => a + b.total, 0) === value.total &&
      value.buckets.reduce((a, b) => a + b.dispatchAdmitted, 0) ===
        value.dispatchAdmitted &&
      state.options.every(
        (s) =>
          value.buckets.reduce((a, b) => a + b.states[s], 0) ===
          value.states[s],
      ) &&
      binding.options.every(
        (s) =>
          value.buckets.reduce((a, b) => a + b.sourceBindings[s], 0) ===
          value.sourceBindings[s],
      )
    );
  });
export const privateCommandJournalOutput = z.strictObject({
  state: z.literal("listed"),
  receipts: z.array(privateCommandReceipt).max(20),
  next: commandJournalCursor.nullable(),
  summary: privateCommandJournalSummary.optional(),
});
type Query = z.infer<typeof privateCommandJournalInput>;
type Output = z.infer<typeof privateCommandJournalOutput>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
export function matchesCommandJournal(output: Output, query: Query): boolean {
  if (
    (query.summaryDays !== undefined) !== (output.summary !== undefined) ||
    (output.summary &&
      (output.summary.days !== query.summaryDays ||
        output.summary.operation !== (query.operation ?? "all")))
  )
    return false;
  let prev = query.after;
  for (const row of output.receipts) {
    const current = {
      createdAtMs: Date.parse(row.createdAt),
      operationId: row.operationId,
    };
    if (
      row.sourceId !== query.source ||
      (query.operation !== undefined && row.operation !== query.operation) ||
      (query.batchRef !== undefined &&
        row.batch?.reference !== query.batchRef) ||
      !commandJournalCursor.safeParse(current).success ||
      (prev &&
        (current.createdAtMs < prev.createdAtMs ||
          (current.createdAtMs === prev.createdAtMs &&
            current.operationId <= prev.operationId)))
    )
      return false;
    prev = current;
  }
  return (
    output.next === null ||
    (output.receipts.length === 20 &&
      prev?.createdAtMs === output.next.createdAtMs &&
      prev.operationId === output.next.operationId)
  );
}
/** Only the existing local ledger's read-only list action is reachable. No Arr
 * contact, dispatch, recovery or file/transfer conclusion is performed. */
export function createPrivateCommandJournal(store: Store) {
  return async (
    actor: string,
    input: unknown,
    permission: Permission,
    production?: { digest: Uint8Array; custom?: CustomSourceReadAuthorization },
  ): Promise<Output | null> => {
    const query = privateCommandJournalInput.safeParse(input);
    if (!query.success || permission.signal.aborted) return null;
    try {
      if (!(await permission.stillSignedIn()) || permission.signal.aborted)
        return null;
      const candidate = {
        sourceId: query.data.source,
        ...(query.data.after ? { after: query.data.after } : {}),
        ...(query.data.operation ? { operation: query.data.operation } : {}),
        ...(query.data.batchRef ? { batchRef: query.data.batchRef } : {}),
        ...(query.data.summaryDays !== undefined
          ? { summaryDays: query.data.summaryDays }
          : {}),
      };
      const result = production
        ? await store.readOwnedCommandJournal?.(
            actor,
            candidate,
            production.digest,
            production.custom,
          )
        : await store.runArrCommandLedger(actor, "list", candidate);
      const output = privateCommandJournalOutput.safeParse(result);
      if (
        !output.success ||
        !matchesCommandJournal(output.data, query.data) ||
        (production &&
          (output.data.receipts.some(
            (r) => r.sourceBinding !== "current-activation",
          ) ||
            (output.data.summary !== undefined &&
              (output.data.summary.sourceBindings["current-activation"] !==
                output.data.summary.total ||
                output.data.summary.sourceBindings.changed !== 0 ||
                output.data.summary.sourceBindings.unknown !== 0)))) ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn()) ||
        permission.signal.aborted
      )
        return null;
      return output.data;
    } catch {
      return null;
    }
  };
}
