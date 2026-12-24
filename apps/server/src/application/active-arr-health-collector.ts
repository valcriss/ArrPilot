import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import {
  createVerifiedArrStatus,
  createVerifiedSupervisionHealth,
  createVerifiedSupervisionStorage,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "listHealthCollectorSources"
  | "readHealthCollectorBinding"
  | "recordHealthObservation"
  | "readActiveArrBinding"
  | "readActiveArrKey"
>;
type HealthState = Parameters<Store["recordHealthObservation"]>[1]["state"];
/** Independent read-only health collection per pinned active source, not per
 * Web/MCP caller or scheduled-search rule. No native writes, no raw messages,
 * no read after authorization or activation is withdrawn. */
export function createActiveArrHealthCollector({
  store,
  approval,
  openEnvelope,
  connect,
}: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
}) {
  const inFlight = new Set<string>();
  async function observe(
    source: string,
    outer: AbortSignal,
    expectedActivation?: string,
  ) {
    const pin = approval.find(source);
    if (!pin || outer.aborted || inFlight.has(source)) return;
    inFlight.add(source);
    const signal = AbortSignal.any([outer, AbortSignal.timeout(12000)]);
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      const first = await store.readHealthCollectorBinding(source);
      if (
        !first ||
        first.sourceId !== source ||
        (expectedActivation !== undefined &&
          first.activationId !== expectedActivation) ||
        signal.aborted
      )
        return;
      const bind = () =>
        store.readActiveArrBinding(
          first.actorId,
          source,
          pin.baseUrl,
          pin.address,
          digest,
          openEnvelope,
        );
      const initial = await bind();
      if (!initial || initial.id !== source || initial.kind !== first.kind)
        return;
      const guard = async () => {
        if (signal.aborted) return false;
        const fresh = await store.readHealthCollectorBinding(source);
        if (
          !fresh ||
          fresh.actorId !== first.actorId ||
          fresh.activationId !== first.activationId ||
          fresh.version !== first.version ||
          fresh.kind !== first.kind
        )
          return false;
        const latest = await bind();
        return latest?.revision === initial.revision && !signal.aborted;
      };
      const target = {
        kind:
          first.kind === "radarr" ? ("Radarr" as const) : ("Sonarr" as const),
        instanceId: source,
        storedBaseUrl: initial.baseUrl,
        addresses: [pin.address],
      };
      const options = {
        admit: approval.admit,
        connect: connect ?? createLocalVerifiedArrChannel(),
        readKey: async (id: string, keySignal: AbortSignal) =>
          id === source && !keySignal.aborted && (await guard())
            ? store.readActiveArrKey(
                first.actorId,
                source,
                pin.baseUrl,
                pin.address,
                digest,
                openEnvelope,
                initial.revision,
              )
            : null,
      };
      const perm = { signal, canContinue: guard };
      const began = performance.now();
      const status = await createVerifiedArrStatus(options)(target, perm);
      const latencyMs = Math.round(performance.now() - began);
      let state: HealthState;
      if (status.state === "reachable") {
        if (status.version !== first.version) state = "incompatible";
        else {
          const health = await createVerifiedSupervisionHealth(options)(
            target,
            perm,
          );
          const storage = await createVerifiedSupervisionStorage(options)(
            target,
            perm,
          );
          state =
            health.state === "degraded" ||
            storage.state === "degraded" ||
            latencyMs > 2000
              ? "degraded"
              : health.state === "normal" && storage.state === "normal"
                ? "operational"
                : "unknown";
        }
      } else if (status.state === "auth-rejected") state = "auth-rejected";
      else if (
        status.state === "unexpected-service" ||
        status.state === "peer-denied"
      )
        state = "incompatible";
      else if (status.state === "timeout" || status.state === "unavailable")
        state = "unavailable";
      else state = "unknown";
      if (!(await guard())) return;
      const recorded = await store.recordHealthObservation(first, {
        observedAtMs: Date.now(),
        state,
        latencyMs: Math.min(60000, Math.max(0, latencyMs)),
      });
      if (recorded === "recorded" || recorded === "duplicate") return state;
    } catch {
      /* a failed collector operation implies missing coverage */
    } finally {
      digest.fill(0);
      inFlight.delete(source);
    }
  }
  const collect = async (signal: AbortSignal) => {
    if (signal.aborted) return;
    const ids = (await store.listHealthCollectorSources())
      .filter((id) => approval.find(id) !== null)
      .slice(0, 16);
    let cursor = 0;
    await Promise.all(
      Array.from({ length: Math.min(4, ids.length) }, async () => {
        while (!signal.aborted && cursor < ids.length)
          await observe(ids[cursor++]!, signal);
      }),
    );
  };
  return Object.assign(collect, {
    observePinnedSource: (
      source: string,
      activationId: string,
      signal: AbortSignal,
    ) => observe(source, signal, activationId),
  });
}
