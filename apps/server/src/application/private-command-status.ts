import { z } from "zod";
import {
  privateCommandReceipt,
  privateCommandJournalInput,
} from "./private-command-journal.js";

export const privateCommandStatusInput = z.strictObject({
  source: privateCommandJournalInput.shape.source,
  operationId: privateCommandReceipt.shape.operationId,
});
const status = z.enum([
  "queued",
  "started",
  "completed",
  "failed",
  "aborted",
  "cancelled",
  "orphaned",
]);
const common = {
  source: privateCommandStatusInput.shape.source,
  operationId: privateCommandStatusInput.shape.operationId,
  transfer: z.literal("not-checked"),
  file: z.literal("not-checked"),
};
export const privateCommandStatusOutput = z.discriminatedUnion("state", [
  z.strictObject({
    ...common,
    state: z.literal("unverified"),
    reason: z.enum([
      "not-accepted-search",
      "source-binding-unknown",
      "source-binding-changed",
      "native-command-unverified",
    ]),
  }),
  z.strictObject({
    ...common,
    state: z.literal("observed"),
    nativeCommandId: z.number().int().min(1).max(2147483647),
    status,
    queuedAt: z.iso.datetime(),
    observedAt: z.iso.datetime(),
    identity: z.literal("current-activation-command-target"),
  }),
]);
export type CommandStatusQuery = z.infer<typeof privateCommandStatusInput>;
export type CommandStatusOutput = z.infer<typeof privateCommandStatusOutput>;
export type LocalCommandReceipt = z.infer<typeof privateCommandReceipt>;
const maxSkewMs = 120_000;
const rawCommand = z.object({
  id: z.number().int().positive().max(2147483647),
  name: z.enum(["MoviesSearch", "EpisodeSearch"]),
  body: z.object({
    movieIds: z
      .array(z.number().int().positive().max(2147483647))
      .max(1)
      .optional(),
    episodeIds: z
      .array(z.number().int().positive().max(2147483647))
      .max(1)
      .optional(),
  }),
  status,
  queued: z.iso.datetime({ offset: true }),
});
export function commandEvidenceEligibility(receipt: LocalCommandReceipt) {
  if (
    receipt.operation !== "targeted-search" ||
    receipt.state !== "accepted" ||
    receipt.nativeCommandId === null ||
    receipt.dispatchAdmittedAt === null
  )
    return "not-accepted-search" as const;
  if (receipt.sourceBinding !== "current-activation")
    return receipt.sourceBinding === "changed"
      ? ("source-binding-changed" as const)
      : ("source-binding-unknown" as const);
  return null;
}
export function commandStatusUnknown(
  query: CommandStatusQuery,
  reason: Extract<CommandStatusOutput, { state: "unverified" }>["reason"],
): CommandStatusOutput {
  return {
    state: "unverified",
    ...query,
    reason,
    transfer: "not-checked",
    file: "not-checked",
  };
}
/** Exact native command ID, type, singleton target and bounded queue time.
 * Native command completion is still not transfer/import/file evidence. */
export function projectPrivateCommandStatus(
  receipt: LocalCommandReceipt,
  raw: unknown,
  now = new Date(),
): CommandStatusOutput | null {
  if (
    commandEvidenceEligibility(receipt) !== null ||
    receipt.dispatchAdmittedAt === null
  )
    return null;
  const parsed = rawCommand.safeParse(raw);
  if (!parsed.success || parsed.data.id !== receipt.nativeCommandId)
    return null;
  const { name, body, queued, status } = parsed.data;
  const target = receipt.target;
  const exact =
    target.kind === "film"
      ? name === "MoviesSearch" &&
        body.movieIds?.length === 1 &&
        body.movieIds[0] === target.movieId &&
        body.episodeIds === undefined
      : name === "EpisodeSearch" &&
        body.episodeIds?.length === 1 &&
        body.episodeIds[0] === target.episodeId &&
        body.movieIds === undefined;
  const time = Date.parse(queued),
    admitted = Date.parse(receipt.dispatchAdmittedAt),
    settled = Date.parse(receipt.updatedAt);
  if (
    !exact ||
    ![time, admitted, settled, now.valueOf()].every(Number.isFinite) ||
    settled < admitted ||
    time < admitted - maxSkewMs ||
    time > settled + maxSkewMs ||
    time > now.valueOf() + maxSkewMs
  )
    return null;
  return {
    state: "observed",
    source: receipt.sourceId,
    operationId: receipt.operationId,
    nativeCommandId: parsed.data.id,
    status,
    queuedAt: new Date(time).toISOString(),
    observedAt: now.toISOString(),
    identity: "current-activation-command-target",
    transfer: "not-checked",
    file: "not-checked",
  };
}
