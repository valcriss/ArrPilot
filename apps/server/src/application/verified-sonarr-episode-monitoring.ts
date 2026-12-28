import { withPrivateCatalogueMutation } from "./private-catalogue-observation-cache.js";
import { canonicalIp } from "../network/canonical-ip.js";
import type { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import {
  createLocalVerifiedEpisodeMonitoringChannel,
  maxEpisodeMonitoringResponseBytes,
} from "../network/local-verified-sonarr-episode-monitoring-channel.js";
import { acceptsArrStatusContentType } from "./arr-status-response.js";
import {
  buildNativeEpisodeMonitoring,
  bindEpisodeMonitoringEvidence,
  episodeMonitoringIntent,
  projectNativeEpisodeMonitoringAcceptance,
} from "./sonarr-episode-monitoring-contract.js";
type Connect = ReturnType<typeof createLocalVerifiedEpisodeMonitoringChannel>;
type Admission = Readonly<{
  signal: AbortSignal;
  canContinue: () => Promise<boolean>;
}>;
type Source = Readonly<{
  kind: "Sonarr";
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
/** Dedicated internal one-shot exact PUT on an already observed series. Caller
 * independently verifies explicit confirmation, live source grant/epoch,
 * stable complete evidence and durable single admission. Never activates the
 * series or searches. Native qualification and durable wiring remain separate. No externally
 * provided native payload or raw URL is accepted. */
export function createVerifiedSonarrEpisodeMonitoringTransport({
  admit,
  connect = createLocalVerifiedEpisodeMonitoringChannel(),
  readKey,
  timeoutMs = 15000,
}: Options) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
    throw Error("Invalid episode monitoring timeout");
  return (rawSource: Source, permission: Admission) => {
    const source = Object.freeze({
      ...rawSource,
      addresses: Object.freeze([...rawSource.addresses]),
    });
    let used = false;
    return async (intent: unknown, evidence: unknown) => {
      const parsed = episodeMonitoringIntent.safeParse(intent),
        bound = bindEpisodeMonitoringEvidence(intent, evidence),
        command = buildNativeEpisodeMonitoring(intent, evidence);
      if (
        used ||
        !permission ||
        !parsed.success ||
        !bound ||
        command?.state !== "ready" ||
        source.kind !== "Sonarr" ||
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
              path: plan.basePath + "/api/v3/episode/monitor",
              apiKey: dispatchKey,
              command: Object.freeze(command.payload),
            }),
            signal,
          ),
        );
        if (
          !(await permission.canContinue()) ||
          signal.aborted ||
          response.status !== 202 ||
          !acceptsArrStatusContentType(response.contentType) ||
          response.body.byteLength > maxEpisodeMonitoringResponseBytes
        )
          return unknown;
        return projectNativeEpisodeMonitoringAcceptance(
          parsed.data,
          bound.evidence,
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
