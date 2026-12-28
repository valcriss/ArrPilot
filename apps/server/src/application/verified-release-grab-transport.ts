import { withPrivateCatalogueMutation } from "./private-catalogue-observation-cache.js";
import { z } from "zod";
import { canonicalIp } from "../network/canonical-ip.js";
import type { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import {
  createLocalVerifiedReleaseGrabChannel,
  maxReleaseGrabResponseBytes,
} from "../network/local-verified-arr-release-grab-channel.js";
import {
  nativeReleaseGrabPayload,
  type NativeReleaseGrabPayload,
} from "../network/release-grab-native-contract.js";
import {
  acceptsArrStatusContentType,
  type ArrKind,
} from "./arr-status-response.js";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import {
  consumeTransientNativeReleaseGrab,
  type NativeReleaseGrabIdentity,
} from "./private-release-grab-material.js";

type Connect = ReturnType<typeof createLocalVerifiedReleaseGrabChannel>;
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
const intent = z.strictObject({
  sourceId: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  operationId: z.uuidv4(),
  operation: z.literal("release-grab"),
  channel: z.enum(["web", "mcp"]),
  target: isolatedReleaseTarget,
});
const unknown = { status: "unknown" } as const;

/** Pinned native v3 controllers return the supplied ReleaseResource after
 * DownloadReport succeeds. Its echo is acknowledgment only, not a transfer,
 * queue or imported-file observation. Anything ambiguous (including HTTP
 * 404 or 409) remains unknown. No rejection override or retry path. */
export function projectReleaseGrabAcceptance(
  expected: NativeReleaseGrabPayload,
  raw: unknown,
) {
  const payload = nativeReleaseGrabPayload.safeParse(expected);
  const response = z
    .object({
      guid: z.string(),
      indexerId: z.int().positive(),
      shouldOverride: z.boolean().nullish(),
    })
    .safeParse(raw);
  if (
    !payload.success ||
    !response.success ||
    response.data.shouldOverride === true ||
    response.data.guid !== payload.data.guid ||
    response.data.indexerId !== payload.data.indexerId
  )
    return unknown;
  return { status: "accepted" as const };
}

/** Internal dormant transport; do not bind this to Web/MCP before a specific
 * durable release-grab permission/claim/admission and isolated native
 * qualification exist. Fresh selection is a separate one-use capability.
 * It cannot accept a GUID, URL, override or indexer ID from the caller. */
export function createVerifiedReleaseGrabTransport({
  admit,
  connect = createLocalVerifiedReleaseGrabChannel(),
  readKey,
  timeoutMs = 6000,
}: Options) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
    throw Error("Invalid release grab deadline");
  return (
    input: Source,
    permission: Admission,
    capability: Readonly<NativeReleaseGrabIdentity>,
  ) => {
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
        const native = consumeTransientNativeReleaseGrab(capability, {
          sourceId: q.data.sourceId,
          operationId: q.data.operationId,
          target: q.data.target,
        });
        if (!native || !(await permission.canContinue()) || !verified())
          return unknown;
        const dispatchKey = key.toString("ascii");
        const response = await withPrivateCatalogueMutation(() =>
          connected.dispatch(
            Object.freeze({
              authority: plan.authority,
              path: plan.basePath + "/api/v3/release",
              apiKey: dispatchKey,
              release: Object.freeze(native),
            }),
            signal,
          ),
        );
        try {
          if (
            !(await permission.canContinue()) ||
            signal.aborted ||
            response.status !== 200 ||
            !acceptsArrStatusContentType(response.contentType) ||
            response.body.byteLength > maxReleaseGrabResponseBytes
          )
            return unknown;
          return projectReleaseGrabAcceptance(
            native,
            JSON.parse(
              new TextDecoder("utf-8", { fatal: true }).decode(response.body),
            ),
          );
        } finally {
          response.body.fill(0);
        }
      } catch {
        return unknown;
      } finally {
        key?.fill(0);
        try {
          channel?.close();
        } catch {
          /* No exception details. */
        }
      }
    };
  };
}
