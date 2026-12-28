import {
  calendarWindowsAt,
  type acquireStartupDatabase,
} from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedArrVersionStatus,
  createVerifiedNativeCalendarObservationReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { testedReadReference } from "./service-version-projection.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "listHealthCollectorSources"
  | "readHealthCollectorBinding"
  | "readActiveArrBinding"
  | "readActiveArrKey"
  | "claimCalendarObservationWindow"
  | "recordCalendarObservation"
>;
/** Opt-in read collector. At most two bounded windows per pinned active
 * source per five minute slot; no absent-row inference, no native mutation,
 * no subscription or remote delivery authority from the collection flag. */
export function createActiveArrCalendarCollector({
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
  async function collect(source: string, outer: AbortSignal) {
    const pin = approval.find(source);
    if (!pin || outer.aborted) return;
    const signal = AbortSignal.any([outer, AbortSignal.timeout(15000)]);
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      const first = await store.readHealthCollectorBinding(source);
      if (
        !first ||
        first.sourceId !== source ||
        first.version !== testedReadReference[first.kind] ||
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
      const windows = [];
      for (const window of calendarWindowsAt(Date.now())) {
        if (!(await guard())) return;
        if (await store.claimCalendarObservationWindow(first, window))
          windows.push(window);
      }
      if (windows.length === 0 || !(await guard())) return;
      const permit = { signal, canContinue: guard };
      const status = await createVerifiedArrVersionStatus(options)(
        target,
        permit,
      );
      const compatible =
        status.state === "reachable" && status.version === first.version;
      const reader = createVerifiedNativeCalendarObservationReader(options);
      for (const window of windows) {
        if (!(await guard())) return;
        const rows = compatible ? await reader(target, permit, window) : null;
        if (!(await guard())) return;
        await store.recordCalendarObservation(first, window, Date.now(), rows);
      }
    } catch {
      /* No incomplete response can become an observation. */
    } finally {
      digest.fill(0);
    }
  }
  return async (signal: AbortSignal) => {
    if (signal.aborted) return;
    const ids = (await store.listHealthCollectorSources())
      .filter((id) => approval.find(id) !== null)
      .slice(0, 16);
    let cursor = 0;
    await Promise.all(
      Array.from({ length: Math.min(4, ids.length) }, async () => {
        while (!signal.aborted && cursor < ids.length)
          await collect(ids[cursor++]!, signal);
      }),
    );
  };
}
