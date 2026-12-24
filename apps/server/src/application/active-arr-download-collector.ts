import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedArrStatus,
  createVerifiedPrivateQueueReader,
  createVerifiedPrivateHistoryReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { privateQueueOutput } from "./private-arr-queue.js";
import { privateHistoryOutput } from "./private-arr-history.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "listHealthCollectorSources"
  | "readHealthCollectorBinding"
  | "readActiveArrBinding"
  | "readActiveArrKey"
  | "recordDownloadObservation"
>;
type Sample = Parameters<Store["recordDownloadObservation"]>[1];
type Kind = "sonarr" | "radarr";
function sumKnown(values: (number | null)[]) {
  let n = 0,
    total = 0,
    overflow = false;
  for (const v of values)
    if (v !== null) {
      n++;
      total += v;
      if (!Number.isSafeInteger(total)) overflow = true;
    }
  return { known: n, bytes: n > 0 && !overflow ? total : null };
}
/** Aggregate precisely the first unfiltered native page, not identities or
 * inferred transfers. No title, path, message or native row ID is retained. */
export function projectDownloadQueue(
  kind: Kind,
  raw: unknown,
): Sample["queue"] {
  const p = privateQueueOutput.safeParse(raw);
  if (
    !p.success ||
    p.data.state !== "observed" ||
    p.data.kind !== kind ||
    p.data.page !== 1 ||
    p.data.appliedFilters !== undefined ||
    p.data.comparison !== undefined ||
    p.data.rows.length !== Math.min(25, p.data.totalRecords) ||
    new Set(p.data.rows.map((r) => r.queueId)).size !== p.data.rows.length
  )
    return null;
  const q = {
    total: p.data.totalRecords,
    rows: p.data.rows.length,
    waiting: 0,
    downloading: 0,
    paused: 0,
    importing: 0,
    blocked: 0,
    failed: 0,
    other: 0,
  };
  for (const r of p.data.rows) {
    switch (r.state) {
      case "queued":
      case "delayed":
        q.waiting++;
        break;
      case "downloading":
        q.downloading++;
        break;
      case "paused":
        q.paused++;
        break;
      case "import-pending":
      case "importing":
        q.importing++;
        break;
      case "import-blocked":
        q.blocked++;
        break;
      case "failure":
        q.failed++;
        break;
      default:
        q.other++;
    }
  }
  const size = sumKnown(p.data.rows.map((r) => r.sizeBytes)),
    remaining = sumKnown(p.data.rows.map((r) => r.remainingBytes));
  return {
    ...q,
    sizeKnown: size.known,
    sizeBytes: size.bytes,
    remainingKnown: remaining.known,
    remainingBytes: remaining.bytes,
  };
}
export function projectDownloadHistory(
  kind: Kind,
  raw: unknown,
): Sample["history"] {
  const p = privateHistoryOutput.safeParse(raw);
  if (
    !p.success ||
    p.data.state !== "observed" ||
    p.data.kind !== kind ||
    p.data.page !== 1 ||
    p.data.appliedFilters !== undefined ||
    p.data.relatedHistory !== undefined ||
    p.data.rows.length !== Math.min(25, p.data.totalRecords) ||
    new Set(p.data.rows.map((r) => r.eventId)).size !== p.data.rows.length
  )
    return null;
  const h = {
    total: p.data.totalRecords,
    rows: p.data.rows.length,
    grabs: 0,
    imports: 0,
    failures: 0,
    other: 0,
    dated: 0,
  };
  for (const r of p.data.rows) {
    if (r.event === "grab-recorded") h.grabs++;
    else if (r.event === "import-recorded") h.imports++;
    else if (r.event === "failure-recorded") h.failures++;
    else h.other++;
    if (r.occurredAt !== null) h.dated++;
  }
  return h;
}
/** Separate from webhooks, per-user refresh and scheduler/command ledgers.
 * Bound to the current pinned activated source and authorized collector. */
export function createActiveArrDownloadCollector({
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
  async function observe(source: string, outer: AbortSignal) {
    const pin = approval.find(source);
    if (!pin || outer.aborted || inFlight.has(source)) return;
    inFlight.add(source);
    const signal = AbortSignal.any([outer, AbortSignal.timeout(15000)]),
      digest = Buffer.from(pin.keySha256, "hex");
    try {
      const first = await store.readHealthCollectorBinding(source);
      if (!first || first.sourceId !== source || signal.aborted) return;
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
          fresh.sourceId !== source ||
          fresh.actorId !== first.actorId ||
          fresh.activationId !== first.activationId ||
          fresh.version !== first.version ||
          fresh.kind !== first.kind
        )
          return false;
        return (await bind())?.revision === initial.revision && !signal.aborted;
      };
      const target = {
        kind:
          first.kind === "sonarr" ? ("Sonarr" as const) : ("Radarr" as const),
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
      const permit = { signal, canContinue: guard };
      if (!(await guard())) return;
      const status = await createVerifiedArrStatus(options)(target, permit);
      if (!(await guard())) return;
      let queue: Sample["queue"] = null,
        history: Sample["history"] = null;
      if (status.state === "reachable" && status.version === first.version) {
        queue = projectDownloadQueue(
          first.kind,
          await createVerifiedPrivateQueueReader(options)(target, permit, 1),
        );
        if (!(await guard())) return;
        history = projectDownloadHistory(
          first.kind,
          await createVerifiedPrivateHistoryReader(options)(target, permit, 1),
        );
        if (!(await guard())) return;
        const finalStatus = await createVerifiedArrStatus(options)(
          target,
          permit,
        );
        if (
          finalStatus.state !== "reachable" ||
          finalStatus.version !== first.version
        ) {
          queue = null;
          history = null;
        }
      }
      if (!(await guard())) return;
      await store.recordDownloadObservation(first, {
        observedAtMs: Date.now(),
        queue,
        history,
      });
    } catch {
      /* the missing sample is explicit coverage loss, never an empty queue */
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
  return collect;
}
