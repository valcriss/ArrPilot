import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { productionObservationTransport } from "./production-observation-transport.js";
import {
  createVerifiedArrStatus,
  createVerifiedPrivateWebCatalogue,
  createVerifiedRadarrStreamProbe,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import {
  projectPrivateCataloguePage,
  privateSingleCataloguePageOutput,
} from "./local-mcp-private-catalogue-page.js";
import { matchesPrivateCatalogueStatistics } from "./private-library-statistics.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "listHealthCollectorSources"
  | "readHealthCollectorBinding"
  | "readActiveArrBinding"
  | "readActiveArrKey"
  | "libraryDailyObservationDue"
  | "recordLibraryDailyObservation"
>;

/** Opt-in hourly retry of one successful aggregate per current UTC day. Source
 * activation, administrator MFA/grant, pinned peer, revision, version and
 * maintenance are revalidated. Never persists catalogue rows or partial reads. */
export function createActiveArrLibraryCollector({
  store,
  approval,
  openEnvelope,
  connect,
  productionPlainHttpRead,
}: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
  productionPlainHttpRead?: true;
}) {
  let cursor = 0;
  let running = false;
  async function observe(source: string, outer: AbortSignal) {
    const pin = approval.find(source);
    if (!pin || outer.aborted) return;
    const signal = AbortSignal.any([outer, AbortSignal.timeout(30000)]);
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      const first = await store.readHealthCollectorBinding(source);
      if (
        !first ||
        first.sourceId !== source ||
        signal.aborted ||
        !(await store.libraryDailyObservationDue(first))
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
      const status = async () => {
        const result = await createVerifiedArrStatus(options)(target, permit);
        return result.state === "reachable" && result.version === first.version;
      };
      if (!(await guard()) || !(await status()) || !(await guard())) return;
      const stream =
        first.kind === "radarr"
          ? await createVerifiedRadarrStreamProbe(options)(target, permit)
          : null;
      const catalogue =
        first.kind === "radarr"
          ? stream?.state === "movies-streamed"
            ? { kind: "radarr" as const, library: { movies: stream.movies } }
            : null
          : await createVerifiedPrivateWebCatalogue(options)(target, permit);
      if (
        !catalogue ||
        !("kind" in catalogue) ||
        catalogue.kind !== first.kind ||
        !(await guard()) ||
        !(await status()) ||
        !(await guard())
      )
        return;
      const input = { source, page: 1, includeStatistics: true as const };
      const projection = privateSingleCataloguePageOutput.safeParse(
        projectPrivateCataloguePage(catalogue, input),
      );
      if (
        !projection.success ||
        projection.data.state !== "observed" ||
        !matchesPrivateCatalogueStatistics(projection.data, input) ||
        !(await guard())
      )
        return;
      const stats = projection.data.statistics!;
      const metric =
        stats.kind === "radarr"
          ? {
              metricKnown: stats.storage.knownReportedFiles,
              metricUnknown: stats.storage.unknownReportedFiles,
              declaredTotal: stats.storage.declaredBytes,
            }
          : {
              metricKnown: stats.episodeFiles.knownSeries,
              metricUnknown: stats.episodeFiles.unknownSeries,
              declaredTotal: stats.episodeFiles.declaredCount,
            };
      await store.recordLibraryDailyObservation(first, {
        capturedAtMs: Date.parse(stats.observedAt),
        kind: stats.kind,
        titles: stats.titles,
        monitored: stats.monitoring.monitored,
        reported: stats.files.reported,
        noFile: stats.files.none,
        unknownFile: stats.files.unknown,
        ...metric,
      });
    } catch {
      /* Missing day remains unobserved, never an empty library. */
    } finally {
      digest.fill(0);
    }
  }
  return async (signal: AbortSignal) => {
    if (signal.aborted || running) return;
    running = true;
    try {
      const ids = (await store.listHealthCollectorSources()).filter(
        (id) => approval.find(id) !== null,
      );
      if (!ids.length) return;
      // Bounded serial work, rotating so later pinned sources are not starved.
      const offset = cursor % ids.length,
        planned = Math.min(16, ids.length);
      for (let i = 0; i < planned && !signal.aborted; i++) {
        await observe(ids[(offset + i) % ids.length]!, signal);
        cursor = (offset + i + 1) % ids.length;
      }
    } finally {
      running = false;
    }
  };
}
