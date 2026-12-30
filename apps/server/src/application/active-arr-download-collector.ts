import type { TransferIncidentFingerprints } from "./private-transfer-incident-fingerprints.js";
import { createHmac, randomBytes } from "node:crypto";
import { collectNativeTransferKeys } from "./private-arr-native-transfer-identity.js";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { productionObservationTransport } from "./production-observation-transport.js";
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
type Tracking = NonNullable<Parameters<Store["recordDownloadObservation"]>[2]>;
export function downloadStagnationCandidates(
  kind: Kind,
  raw: unknown,
  value: unknown,
  secret: Buffer,
  scope: readonly string[],
  thresholdMinutes: number,
  candidateKeys?: Map<number, string>,
): Tracking | undefined {
  const p = privateQueueOutput.safeParse(value);
  if (
    !p.success ||
    p.data.state !== "observed" ||
    p.data.kind !== kind ||
    p.data.rows.length !== p.data.totalRecords ||
    p.data.page !== 1 ||
    p.data.appliedFilters ||
    p.data.comparison ||
    !projectDownloadQueue(kind, value)
  )
    return undefined;
  const rows = p.data.rows;
  const scoped = createHmac("sha256", secret)
    .update(JSON.stringify(["download-stagnation-v1", ...scope]))
    .digest();
  try {
    const keys = collectNativeTransferKeys(
      kind === "sonarr" ? "Sonarr" : "Radarr",
      raw,
      new Set(rows.map((r) => r.queueId)),
      scoped,
    );
    const counts = new Map<string, number>();
    for (const key of keys.values())
      counts.set(key, (counts.get(key) ?? 0) + 1);
    const candidates: Tracking["candidates"][number][] = [];
    for (const row of rows) {
      const identity = keys.get(row.queueId),
        t = row.telemetry;
      if (
        !identity ||
        counts.get(identity) !== 1 ||
        row.state !== "downloading" ||
        t?.nativeStatus !== "downloading" ||
        t.nativeTrackedState !== "downloading" ||
        t.attention !== "ok" ||
        t.nativeMessageReported !== false ||
        !t.addedAt ||
        Date.parse(t.addedAt) > Date.parse(p.data.observedAt) ||
        !t.protocol ||
        row.sizeBytes === null ||
        row.sizeBytes <= 0 ||
        row.remainingBytes === null ||
        row.remainingBytes <= 0 ||
        row.remainingBytes > row.sizeBytes
      )
        continue;
      const key = createHmac("sha256", scoped)
        .update(JSON.stringify([identity, t.addedAt, t.protocol]))
        .digest("hex");
      candidateKeys?.set(row.queueId, key);
      candidates.push({
        key,
        size: row.sizeBytes,
        remaining: row.remainingBytes,
      });
    }
    return { thresholdMinutes, candidates };
  } finally {
    scoped.fill(0);
  }
}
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
  productionPlainHttpRead,
  stagnationMinutes = 120,
  transferFingerprints,
}: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
  productionPlainHttpRead?: true;
  stagnationMinutes?: number;
  transferFingerprints?: TransferIncidentFingerprints;
}) {
  if (
    !Number.isSafeInteger(stagnationMinutes) ||
    stagnationMinutes < 1 ||
    stagnationMinutes > 1440
  )
    throw Error("DOWNLOAD_STAGNATION_THRESHOLD");
  // Deliberately process scoped: restart cannot claim continuous observation.
  const trackingSecret = randomBytes(32);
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
      const permit = { signal, canContinue: guard };
      if (!(await guard())) return;
      const status = await createVerifiedArrStatus(options)(target, permit);
      if (!(await guard())) return;
      let tracking: Tracking | undefined;
      let transferTracking:
        | NonNullable<Parameters<Store["recordDownloadObservation"]>[3]>
        | undefined;
      let queue: Sample["queue"] = null,
        history: Sample["history"] = null;
      if (status.state === "reachable" && status.version === first.version) {
        queue = projectDownloadQueue(
          first.kind,
          await createVerifiedPrivateQueueReader(options)(
            target,
            permit,
            1,
            undefined,
            undefined,
            (raw, value) => {
              const candidateKeys = new Map<number, string>();
              tracking = downloadStagnationCandidates(
                first.kind,
                raw,
                value,
                trackingSecret,
                [
                  source,
                  first.activationId,
                  first.actorId,
                  first.version,
                  initial.revision,
                ],
                stagnationMinutes,
                candidateKeys,
              );
              transferTracking = transferFingerprints?.(
                first.kind,
                raw,
                value,
                [
                  source,
                  first.activationId,
                  first.actorId,
                  first.version,
                  initial.revision,
                ],
                candidateKeys,
              );
            },
          ),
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
          tracking = undefined;
          transferTracking = undefined;
        }
      }
      if (!(await guard())) return;
      const sample = { observedAtMs: Date.now(), queue, history };
      if (queue && transferTracking)
        await store.recordDownloadObservation(
          first,
          sample,
          tracking,
          transferTracking,
        );
      else if (queue && tracking)
        await store.recordDownloadObservation(first, sample, tracking);
      else await store.recordDownloadObservation(first, sample);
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
