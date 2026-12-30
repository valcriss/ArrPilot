import {
  isKnownServiceBranch,
  testedReadReference,
} from "./service-version-projection.js";
import type {
  ServiceVersionEvidence,
  acquireStartupDatabase,
} from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import {
  createVerifiedArrVersionStatus,
  createVerifiedArrUpdates,
  createVerifiedSupervisionHealth,
  createVerifiedSupervisionStorage,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { productionObservationTransport } from "./production-observation-transport.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "listHealthCollectorSources"
  | "readHealthCollectorBinding"
  | "recordHealthObservation"
  | "readServiceUpdateDue"
  | "readActiveArrBinding"
  | "readActiveArrKey"
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      "recordScheduledDiagnostic"
    >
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
  productionPlainHttpRead,
  checkUpdates = false,
}: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
  productionPlainHttpRead?: true;
  checkUpdates?: boolean;
}) {
  const inFlight = new Set<string>();
  async function observe(
    source: string,
    outer: AbortSignal,
    expectedActivation?: string,
    scheduled = false,
  ) {
    const pin = approval.find(source);
    if (!pin || outer.aborted || inFlight.has(source)) return;
    inFlight.add(source);
    const cycleStartedAt = Date.now();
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
        ...productionObservationTransport(
          pin,
          productionPlainHttpRead,
          connect,
        ),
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
      const status = await createVerifiedArrVersionStatus(options)(
        target,
        perm,
      );
      const statusAt = Date.now();
      const latencyMs = Math.round(performance.now() - began);
      const evidence: {
        nativeHealth: "normal" | "warning" | "critical" | "unknown";
        storage: "normal" | "warning" | "critical" | "unknown";
        latency: "normal" | "warning" | "unknown";
      } = { nativeHealth: "unknown", storage: "unknown", latency: "unknown" };
      const normalize = (v: string) =>
        v === "normal" || v === "warning" || v === "critical"
          ? v
          : ("unknown" as const);
      let state: HealthState;
      let versionEvidence: ServiceVersionEvidence | undefined;
      if (status.state === "reachable") {
        const branch = "branch" in status ? status.branch : "unknown";
        versionEvidence = {
          status: { version: status.version, branch, observedAtMs: statusAt },
        };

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
          evidence.nativeHealth = normalize(health.state);
          evidence.storage = normalize(storage.state);
          evidence.latency = latencyMs > 2000 ? "warning" : "normal";
          state =
            evidence.nativeHealth === "warning" ||
            evidence.nativeHealth === "critical" ||
            evidence.storage === "warning" ||
            evidence.storage === "critical" ||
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
      if (
        checkUpdates &&
        versionEvidence &&
        status.state === "reachable" &&
        status.version === first.version &&
        status.version === testedReadReference[first.kind] &&
        isKnownServiceBranch(versionEvidence.status.branch) &&
        (await store.readServiceUpdateDue(first)) &&
        (await guard())
      ) {
        const update = await createVerifiedArrUpdates(
          options,
          status.version,
          versionEvidence.status.branch,
        )(target, perm);
        versionEvidence = {
          ...versionEvidence,
          update: {
            checkedAtMs: Date.now(),
            state:
              update.state === "available" || update.state === "current"
                ? update.state
                : "unknown",
            candidateVersion:
              update.state === "available" ? update.candidateVersion : null,
          },
        };
      }
      if (!(await guard())) return;
      const recorded = await store.recordHealthObservation(first, {
        observedAtMs: Date.now(),
        state,
        latencyMs: Math.min(60000, Math.max(0, latencyMs)),
        alertEvidence: evidence,
        ...(versionEvidence ? { versionEvidence } : {}),
      });
      if (recorded === "recorded" && scheduled && !signal.aborted) {
        // Reuse the just-persisted observation; no native request is introduced.
        await store.recordScheduledDiagnostic?.(first, cycleStartedAt);
      }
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
          await observe(ids[cursor++]!, signal, undefined, true);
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
