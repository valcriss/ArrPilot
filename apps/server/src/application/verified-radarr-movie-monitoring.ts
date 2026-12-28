import { withPrivateCatalogueMutation } from "./private-catalogue-observation-cache.js";
import { canonicalIp } from "../network/canonical-ip.js";
import type { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import {
  createLocalVerifiedMovieMonitoringChannel,
  maxMovieMonitoringResponseBytes,
} from "../network/local-verified-radarr-movie-monitoring-channel.js";
import { acceptsArrStatusContentType } from "./arr-status-response.js";
import {
  buildNativeMovieMonitoring,
  bindMovieMonitoringEvidence,
  movieMonitoringIntent,
  projectNativeMovieMonitoringAcceptance,
} from "./radarr-movie-monitoring-contract.js";
type Connect = ReturnType<typeof createLocalVerifiedMovieMonitoringChannel>;
type Admission = Readonly<{
  signal: AbortSignal;
  canContinue: () => Promise<boolean>;
}>;
type Source = Readonly<{
  kind: "Radarr";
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
const unknown = { state: "unknown" } as const;
/** Dedicated internal one-shot exact PUT on an already observed movie. Caller
 * independently verifies explicit confirmation, live source grant/epoch,
 * stable complete evidence and durable single admission. Never changes any
 * other movie setting or searches. Native qualification and durable wiring remain separate. No externally
 * provided native payload or raw URL is accepted. */
export function createVerifiedRadarrMovieMonitoringTransport({
  admit,
  connect = createLocalVerifiedMovieMonitoringChannel(),
  readKey,
  timeoutMs = 15000,
}: Options) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
    throw Error("Invalid movie monitoring timeout");
  return (rawSource: Source, permission: Admission) => {
    const source = Object.freeze({
      ...rawSource,
      addresses: Object.freeze([...rawSource.addresses]),
    });
    let used = false;
    return async (intent: unknown, evidence: unknown) => {
      const parsed = movieMonitoringIntent.safeParse(intent),
        bound = bindMovieMonitoringEvidence(intent, evidence),
        command = buildNativeMovieMonitoring(intent, evidence);
      if (
        used ||
        !permission ||
        !parsed.success ||
        !bound ||
        !command ||
        source.kind !== "Radarr" ||
        parsed.data.source !== source.instanceId
      )
        return unknown;
      used = true;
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
          !key.every((byte) => byte >= 33 && byte <= 126)
        )
          return unknown;
        const dispatchKey = key.toString("ascii");
        const response = await withPrivateCatalogueMutation(() =>
          connected.dispatch(
            Object.freeze({
              authority: plan.authority,
              path: plan.basePath + "/api/v3/movie/editor",
              apiKey: dispatchKey,
              command: Object.freeze(command),
            }),
            signal,
          ),
        );
        if (
          !(await permission.canContinue()) ||
          signal.aborted ||
          response.status !== 200 ||
          !acceptsArrStatusContentType(response.contentType) ||
          response.body.byteLength > maxMovieMonitoringResponseBytes
        )
          return unknown;
        return projectNativeMovieMonitoringAcceptance(
          parsed.data,
          response.status,
          JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(response.body),
          ),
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
