import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runArrCommandLedger"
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
export const privateCommandJournalInput = z.strictObject({
  source,
  after: commandJournalCursor.optional(),
});
export const privateCommandReceipt = z.strictObject({
  operationId,
  sourceId: source,
  sourceBinding: z
    .enum(["unknown", "changed", "current-activation"])
    .optional(),
  operation: z.enum(["release-grab", "targeted-search"]),
  channel: z.enum(["web", "mcp"]),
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
  transfer: z.literal("not-checked"),
  file: z.literal("not-checked"),
  events: z
    .array(
      z.strictObject({
        sequence: z.number().int().positive(),
        state,
        reason,
        origin: z.enum(["actor", "adapter", "system"]),
        observedAt: timestamp,
      }),
    )
    .min(1)
    .max(3),
});
export const privateCommandJournalOutput = z.strictObject({
  state: z.literal("listed"),
  receipts: z.array(privateCommandReceipt).max(20),
  next: commandJournalCursor.nullable(),
});
type Query = z.infer<typeof privateCommandJournalInput>;
type Output = z.infer<typeof privateCommandJournalOutput>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
export function matchesCommandJournal(output: Output, query: Query): boolean {
  let prev = query.after;
  for (const row of output.receipts) {
    const current = {
      createdAtMs: Date.parse(row.createdAt),
      operationId: row.operationId,
    };
    if (
      row.sourceId !== query.source ||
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
  ): Promise<Output | null> => {
    const query = privateCommandJournalInput.safeParse(input);
    if (!query.success || permission.signal.aborted) return null;
    try {
      if (!(await permission.stillSignedIn()) || permission.signal.aborted)
        return null;
      const result = await store.runArrCommandLedger(actor, "list", {
        sourceId: query.data.source,
        ...(query.data.after ? { after: query.data.after } : {}),
      });
      const output = privateCommandJournalOutput.safeParse(result);
      if (
        !output.success ||
        !matchesCommandJournal(output.data, query.data) ||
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
