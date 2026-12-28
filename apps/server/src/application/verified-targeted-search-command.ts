import { withPrivateCatalogueMutation } from "./private-catalogue-observation-cache.js";
import { z } from "zod";
import { canonicalIp } from "../network/canonical-ip.js";
import type { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import {
  createLocalVerifiedTargetedSearchChannel,
  maxTargetedSearchResponseBytes,
  type TargetedSearchNativeCommand,
} from "../network/local-verified-arr-command-channel.js";
import {
  acceptsArrStatusContentType,
  type ArrKind,
} from "./arr-status-response.js";
import {
  isolatedReleaseTarget,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";

type Connect = ReturnType<typeof createLocalVerifiedTargetedSearchChannel>;
type Admission = Readonly<{
  signal: AbortSignal;
  canContinue: () => Promise<boolean>;
}>;
type Source = Readonly<{
  kind: ArrKind;
  instanceId: string;
  storedBaseUrl: string;
  addresses: readonly string[];
}>;
type Options = Readonly<{
  admit: ReturnType<typeof createArrPrivateTargetPolicy>;
  connect?: Connect;
  readKey: (instanceId: string, signal: AbortSignal) => Promise<Buffer | null>;
  timeoutMs?: number;
}>;
const intent = z
  .strictObject({
    sourceId: z.string().min(1).max(64),
    operationId: z.uuidv4(),
    operation: z.literal("targeted-search"),
    channel: z.enum(["web", "mcp", "scheduler"]),
    schedulerRunId: z.uuidv4().optional(),
    target: isolatedReleaseTarget,
  })
  .refine(
    (v) => (v.channel === "scheduler") === (v.schedulerRunId !== undefined),
  );
const positive = z.int().positive().max(2147483647);
const nativeReceipt = z.object({
  id: positive,
  name: z.enum(["MoviesSearch", "EpisodeSearch"]),
  body: z.object({
    movieIds: z.tuple([positive]).optional(),
    episodeIds: z.tuple([positive]).optional(),
  }),
  status: z.enum([
    "queued",
    "started",
    "completed",
    "failed",
    "aborted",
    "cancelled",
    "orphaned",
  ]),
  queued: z.iso.datetime({ offset: true }),
});
const unknown = { status: "unknown" } as const;
function commandFor(
  target: IsolatedReleaseTarget,
): TargetedSearchNativeCommand {
  return target.kind === "film"
    ? { name: "MoviesSearch", movieIds: [target.movieId] }
    : { name: "EpisodeSearch", episodeIds: [target.episodeId] };
}
/** A response is accepted only when the exact singleton native target and
 * command type are echoed with a plausible queue timestamp. An ambiguous
 * result never authorizes a retry or claims a transfer or file exists. */
export function projectTargetedSearchAcceptance(
  target: IsolatedReleaseTarget,
  raw: unknown,
  startedAt: number,
  observedAt: number,
) {
  const p = nativeReceipt.safeParse(raw);
  if (
    !isolatedReleaseTarget.safeParse(target).success ||
    !p.success ||
    !Number.isFinite(startedAt) ||
    !Number.isFinite(observedAt) ||
    observedAt < startedAt
  )
    return unknown;
  const r = p.data,
    queued = Date.parse(r.queued);
  const same =
    target.kind === "film"
      ? r.name === "MoviesSearch" &&
        r.body.movieIds?.[0] === target.movieId &&
        r.body.episodeIds === undefined
      : r.name === "EpisodeSearch" &&
        r.body.episodeIds?.[0] === target.episodeId &&
        r.body.movieIds === undefined;
  return same && queued >= startedAt - 120000 && queued <= observedAt + 120000
    ? { status: "accepted" as const, nativeCommandId: r.id }
    : unknown;
}
/** Trusted transport for the durable ledger coordinator, not a Web/MCP tool
 * or a source activation. The caller must enforce exact current write grant,
 * confirmation, fresh eligibility and conflict checks before admission.
 * This module cannot reserve or retry instructions and accepts no raw URL
 * or native payload from an external caller. */
export function createVerifiedTargetedSearchTransport({
  admit,
  connect = createLocalVerifiedTargetedSearchChannel(),
  readKey,
  timeoutMs = 6000,
}: Options) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
    throw Error("Invalid targeted search deadline");
  return (input: Source, permission: Admission) => {
    const source = Object.freeze({
      ...input,
      addresses: Object.freeze([...input.addresses]),
    });
    return async (candidate: unknown) => {
      const q = intent.safeParse(candidate);
      if (
        !q.success ||
        q.data.sourceId !== source.instanceId ||
        !["Sonarr", "Radarr"].includes(source.kind) ||
        (q.data.target.kind === "film") !== (source.kind === "Radarr") ||
        !permission
      )
        return unknown;
      const signal = AbortSignal.any([
        AbortSignal.timeout(timeoutMs),
        permission.signal,
      ]);
      let channel: Awaited<ReturnType<Connect>> | undefined,
        key: Buffer | null = null;
      try {
        if (signal.aborted || !(await permission.canContinue())) return unknown;
        const plan = admit(
            source.instanceId,
            source.storedBaseUrl,
            source.addresses,
          ),
          address = plan?.addresses[0];
        if (!plan?.secure || !address || signal.aborted) return unknown;
        const connected = await connect(
          Object.freeze({
            address,
            port: plan.port,
            identity: plan.hostname,
            secure: true,
          }),
          signal,
        );
        channel = connected;
        const verified = () => {
          if (signal.aborted) return false;
          const observed = connected.peer();
          return (
            canonicalIp(observed.address) === address &&
            plan.allowsPeer(observed)
          );
        };
        if (!(await permission.canContinue()) || !verified()) return unknown;
        key = await readKey(source.instanceId, signal);
        if (
          !(await permission.canContinue()) ||
          !verified() ||
          key === null ||
          key.length < 1 ||
          key.length > 256 ||
          !key.every((byte) => byte >= 0x21 && byte <= 0x7e)
        )
          return unknown;
        const startedAt = Date.now();
        const request = Object.freeze({
          authority: plan.authority,
          path: plan.basePath + "/api/v3/command",
          apiKey: key.toString("ascii"),
          command: Object.freeze(commandFor(q.data.target)),
        });
        const response = await withPrivateCatalogueMutation(() =>
          connected.dispatch(request, signal),
        );
        if (
          !(await permission.canContinue()) ||
          signal.aborted ||
          (response.status !== 200 && response.status !== 201) ||
          !acceptsArrStatusContentType(response.contentType) ||
          response.body.byteLength > maxTargetedSearchResponseBytes
        )
          return unknown;
        const raw = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(response.body),
        );
        return projectTargetedSearchAcceptance(
          q.data.target,
          raw,
          startedAt,
          Date.now(),
        );
      } catch {
        return unknown;
      } finally {
        key?.fill(0);
        try {
          channel?.close();
        } catch {
          /* redacted; never retry */
        }
      }
    };
  };
}
