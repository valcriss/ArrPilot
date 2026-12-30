import {
  lookupPresence,
  type LookupPresence,
} from "./private-lookup-presence.js";
import { readLibraryRowMetadata } from "./private-library-metadata.js";
import type { ObservedReleaseTransfer } from "./private-release-evidence-observation.js";
import {
  bindRuleCutoffProfile,
  classifyRuleCutoff,
  type RuleCutoffState,
  type RuleCutoffTargetSummary,
} from "./monitoring-rule-cutoff.js";
import {
  monitoringRuleDraft,
  projectMovieRuleObservation,
  projectSeriesRuleObservation,
  type MonitoringRuleObservation,
} from "./monitoring-rule-contract.js";
import type { MovieMonitoringEvidence } from "./radarr-movie-monitoring-contract.js";
import type { EpisodeMonitoringEvidence } from "./sonarr-episode-monitoring-contract.js";
import type { CurrentFilePointer } from "./private-arr-current-file.js";
import {
  maxPrivateRadarrCollectionsBytes,
  privateRadarrCollectionsInput,
  privateRadarrCollectionsPath,
  privateRadarrCollectionsTimeoutMs,
  privateRadarrCollectionsVersion,
  projectPrivateRadarrCollections,
} from "./private-radarr-collections.js";
import {
  episodeMonitoringIntent,
  episodeMonitoringReadBinding,
  projectEpisodeMonitoringEvidence,
} from "./sonarr-episode-monitoring-contract.js";
import { projectSonarrEpisodeModeEvidence } from "./sonarr-episode-mode-plan.js";
import {
  seriesAdditionIntent,
  bindSeriesAdditionEvidence,
  type SeriesAdditionEvidence,
} from "./sonarr-addition-contract.js";
import {
  privateSonarrSeriesPreparationInput,
  projectSonarrSeriesPreparation,
  readExactSonarrRegistration,
  readSonarrPreparationReferences,
} from "./private-sonarr-series-preparation.js";
import { createHash } from "node:crypto";
import {
  movieAdditionIntent,
  bindMovieAdditionEvidence,
  type MovieAdditionEvidence,
} from "./radarr-addition-contract.js";
import {
  movieMonitoringTarget,
  movieMonitoringNativeVersion,
  readExactRadarrMovieMonitoring,
} from "./radarr-movie-monitoring-contract.js";
import {
  privateRadarrMoviePreparationInput,
  projectRadarrMoviePreparation,
  readExactRadarrRegistration,
  readRadarrPreparationReferences,
} from "./private-radarr-movie-preparation.js";
import {
  privateSonarrLookupInput,
  privateSonarrLookupPath,
  projectPrivateSonarrLookup,
  maxPrivateSonarrLookupBytes,
  privateSonarrLookupTimeoutMs,
  privateSonarrLookupVersion,
} from "./private-sonarr-title-lookup.js";
import {
  privateRadarrLookupInput,
  privateRadarrLookupPath,
  projectPrivateRadarrLookup,
  maxPrivateRadarrLookupBytes,
  privateRadarrLookupTimeoutMs,
  privateRadarrLookupVersion,
} from "./private-radarr-title-lookup.js";
import {
  maxNativeCalendarObservationBytes,
  privateNativeCalendarObservationPath,
  projectPrivateNativeCalendarObservation,
} from "./private-native-calendar-observation.js";
import type { CalendarObservationWindow } from "@arrpilot/database";
import {
  privateQualityProfileInput,
  projectPrivateQualityProfiles,
  projectPrivateQualityAssignment,
  attachPrivateQualityAssessment,
  type PrivateQualityProfileInput,
} from "./private-arr-quality-profile.js";
import {
  privateWantedInput,
  projectPrivateWanted,
  type PrivateWantedInput,
} from "./private-arr-wanted.js";
import {
  commandEvidenceEligibility,
  projectPrivateCommandStatus,
  type LocalCommandReceipt,
} from "./private-command-status.js";
import {
  resolveCurrentFilePointer,
  projectCurrentFile,
} from "./private-arr-current-file.js";
import {
  maxPrivateReleaseBytes,
  privateReleaseSearchTimeoutMs,
  projectPrivateReleaseObservation,
  resolvePrivateReleaseTarget,
} from "./private-arr-release-search.js";
import {
  isolatedReleaseLookup,
  isolatedReleaseTarget,
  type IsolatedReleaseLookup,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";
import {
  privateMediaNativeId,
  projectPrivateMediaEvidence,
} from "./private-arr-media-evidence.js";
import {
  maxPrivateHistoryBytes,
  privateHistoryMaxPage,
  projectPrivateHistory,
  privateHistoryFilters,
  historyNativeEventType,
  resolveHistoryTransferAnchor,
  projectRelatedTransferHistory,
  privateTransferHistoryAnchor,
  type PrivateTransferHistoryAnchor,
  resolveQueueTransferAnchor,
  type PrivateHistoryFilters,
  type privateHistoryOutput,
} from "./private-arr-history.js";
import {
  maxPrivateQueueBytes,
  privateQueueMaxPage,
  projectPrivateQueue,
  privateQueueFilters,
  type PrivateQueueFilters,
  type privateQueueOutput,
} from "./private-arr-queue.js";
import { projectBoundedMovieStream } from "./bounded-movie-projection.js";
import {
  maxPrivateSonarrCalendarBytes,
  privateSonarrCalendarPath,
  privateSonarrCalendarWindow,
  projectPrivateSonarrCalendar,
} from "./private-sonarr-calendar.js";
import { projectPrivateMovieReleaseDates } from "./private-movie-release-dates.js";
import {
  maxPrivateCatalogueBytes,
  maxPrivateCatalogueRows,
} from "./private-arr-catalogue-limits.js";
import {
  isPrivateSonarrSeriesId,
  maxPrivateSonarrEpisodeBytes,
  projectPrivateSonarrEpisodes,
} from "./private-sonarr-episodes.js";
import { projectPrivateCatalogueRows } from "./private-arr-catalogue-selection.js";
import { projectFixtureTitlePresence } from "./fixture-title-presence.js";
import { projectFixtureRegistrationRows } from "./fixture-addition-registration.js";
import { readDemoMoviesResult, readDemoSeriesResult } from "@arrpilot/core";
import { z } from "zod";
import {
  maxArrProfileBytes,
  readArrProfiles,
  readArrRootFolders,
} from "./arr-default-references.js";
import type { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import {
  ArrReadBodyLimit,
  maxVerifiedArrReadBytes,
} from "../network/local-verified-arr-channel.js";
import { canonicalIp } from "../network/canonical-ip.js";
import {
  projectArrVersionStatus,
  projectArrUpdate,
  maxArrUpdateBytes,
} from "./service-version-projection.js";
import type { ServiceBranch } from "@arrpilot/database";
import {
  acceptsArrStatusContentType,
  arrStatusWithoutBody,
  maxArrStatusBytes,
  projectArrStatus,
  type ArrKind,
  type ArrStatus,
} from "./arr-status-response.js";

type Admit = ReturnType<typeof createArrPrivateTargetPolicy>;
type Plan = NonNullable<ReturnType<Admit>>;
type Peer = Parameters<Plan["allowsPeer"]>[0];

type DialTarget = Readonly<{
  address: string;
  port: number;
  identity: string;
  secure: boolean;
}>;

type StatusRequest = Readonly<{
  method: "GET";
  authority: string;
  path: string;
  headers: Readonly<{ Accept: "application/json"; "X-Api-Key": string }>;
}>;

type Channel = Readonly<{
  /** Observations from this channel, not caller-provided configuration. */
  peer: () => Peer;
  /** Sends once on this channel only; no redirect, reconnect or pooling.
   * The transport must apply maxBytes while reading, before buffering.
   */
  exchange: (
    request: StatusRequest,
    maxBytes: number,
    signal: AbortSignal,
  ) => Promise<
    Readonly<{ status: number; contentType: string; body: Uint8Array }>
  >;
  exchangeMovieStream?: <T>(
    request: StatusRequest,
    signal: AbortSignal,
    receive: (
      chunks: AsyncIterable<Uint8Array>,
      contentType: string,
    ) => Promise<T>,
  ) => Promise<T>;
  close: () => void;
}>;

/** Trusted connector; the dedicated streaming capability is optional. */
export type VerifiedArrConnect = (
  target: DialTarget,
  signal: AbortSignal,
) => Promise<Channel>;

type Options = Readonly<{
  admit: Admit;
  /** Trusted adapter. Complete handshake and validate the certificate before
   * returning. Never resolve a name again, proxy a request or write HTTP here.
   */
  connect: VerifiedArrConnect;
  /** Returns a uniquely owned mutable buffer, released after this operation. */
  readKey: (instanceId: string, signal: AbortSignal) => Promise<Buffer | null>;
  timeoutMs?: number;
  /** Production-only explicit read capability from the separately owned pin. */
  productionPlainHttpRead?: true;
}>;

type Input = Readonly<{
  kind: ArrKind;
  instanceId: string;
  storedBaseUrl: string;
  /** Addresses from the trusted resolver/isolated test fixture, never a request. */
  addresses: readonly string[];
}>;

type ReadAdmission = Readonly<{
  signal: AbortSignal;
  canContinue: () => Promise<boolean>;
}>;

type Result =
  | ArrStatus
  | Readonly<{
      state:
        "target-denied" | "peer-denied" | "key-unavailable" | "read-denied";
    }>;

function validKey(bytes: Buffer): boolean {
  return (
    bytes.length >= 1 &&
    bytes.length <= 256 &&
    bytes.every((byte) => byte >= 0x21 && byte <= 0x7e)
  );
}

type QueueReadPath =
  `/api/v3/queue?page=${number}&pageSize=25${"" | `&seriesIds=${number}` | `&movieIds=${number}`}${"" | `&status=${NonNullable<PrivateQueueFilters["nativeStatus"]>}`}${"" | `&protocol=${NonNullable<PrivateQueueFilters["protocol"]>}`}`;
type HistoryReadPath =
  `/api/v3/history?page=${number}&pageSize=25&sortKey=date&sortDirection=descending&${`includeSeries=true&includeEpisode=true${"" | `&seriesIds=${number}${"" | `&episodeId=${number}`}`}` | `includeMovie=true${"" | `&movieIds=${number}`}`}${"" | `&eventType=${number}`}`;
type ArrReadPath =
  | "/api/v3/system/status"
  | "/api/v3/update"
  | "/api/v3/health"
  | "/api/v3/diskspace"
  | "/api/v3/qualityprofile"
  | "/api/v3/rootfolder"
  | "/api/v3/series"
  | "/api/v3/movie"
  | "/api/v3/collection"
  | `/api/v3/collection?tmdbId=${number}`
  | `/api/v3/movie?tmdbId=${number}`
  | `/api/v3/series?tvdbId=${number}`
  | "/api/v3/tag"
  | `/api/v3/movie/lookup?${string}`
  | `/api/v3/series/lookup?${string}`
  | `/api/v3/episode?seriesId=${number}`
  | `/api/v3/episode?seriesId=${number}&includeEpisodeFile=true`
  | `/api/v3/calendar?${string}`
  | QueueReadPath
  | HistoryReadPath
  | `/api/v3/wanted/${"missing" | "cutoff"}?page=${number}&pageSize=25&monitored=${boolean}${"" | "&includeSeries=true"}`
  | `/api/v3/history?page=${number}&pageSize=25&sortKey=date&sortDirection=descending&${`includeSeries=true&includeEpisode=true&seriesIds=${number}&episodeId=${number}` | `includeMovie=true&movieIds=${number}`}&downloadId=${string}`
  | `/api/v3/movie/${number}`
  | `/api/v3/series/${number}`
  | `/api/v3/command/${number}`
  | `/api/v3/moviefile/${number}`
  | `/api/v3/episodefile/${number}`
  | `/api/v3/release?episodeId=${number}`
  | `/api/v3/release?movieId=${number}`;

function createVerifiedRead<T>(
  {
    admit,
    connect,
    readKey,
    timeoutMs = 2500,
    productionPlainHttpRead,
  }: Options,
  endpoint: ArrReadPath,
  project: (kind: ArrKind, bytes: Uint8Array) => T,
  maxBytes = maxArrStatusBytes,
  sizeLimit?: T,
  streamMovies?: (
    chunks: AsyncIterable<Uint8Array>,
    signal: AbortSignal,
  ) => Promise<T>,
) {
  const movieLookup = endpoint.startsWith("/api/v3/movie/lookup?");
  const seriesLookup = endpoint.startsWith("/api/v3/series/lookup?");
  const metadataLookup = movieLookup || seriesLookup;
  const moviePreparation = endpoint.startsWith("/api/v3/movie?tmdbId=");
  const movieCollections =
    endpoint === "/api/v3/collection" ||
    endpoint.startsWith("/api/v3/collection?tmdbId=");
  const seriesPreparation = endpoint.startsWith("/api/v3/series?tvdbId=");
  const tagsPreparation = endpoint === "/api/v3/tag";
  const releaseSearch =
    /^\/api\/v3\/release\?(?:movieId|episodeId)=[1-9][0-9]{0,9}$/u.test(
      endpoint,
    );
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > (releaseSearch ? privateReleaseSearchTimeoutMs : 30_000)
  )
    throw new Error("Invalid Arr status deadline");
  return async (
    { kind, instanceId, storedBaseUrl, addresses }: Input,
    permission?: ReadAdmission,
  ): Promise<Result | T> => {
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = permission
      ? AbortSignal.any([deadline, permission.signal])
      : deadline;
    let channel: Channel | undefined;
    let key: Buffer | null = null;
    try {
      signal.throwIfAborted();
      if (
        (releaseSearch ||
          metadataLookup ||
          moviePreparation ||
          movieCollections ||
          seriesPreparation ||
          tagsPreparation ||
          endpoint === "/api/v3/update") &&
        !permission
      )
        return { state: "read-denied" };
      if (
        ((movieLookup || moviePreparation || movieCollections) &&
          kind !== "Radarr") ||
        ((seriesLookup || seriesPreparation) && kind !== "Sonarr")
      )
        return { state: "read-denied" };
      if (
        streamMovies &&
        (!permission || kind !== "Radarr" || endpoint !== "/api/v3/movie")
      )
        return { state: "read-denied" };
      if (permission && !(await permission.canContinue()))
        return { state: "read-denied" };
      signal.throwIfAborted();
      const plan = admit(instanceId, storedBaseUrl, addresses);
      const address = plan?.addresses[0];
      if (
        plan == null ||
        address === undefined ||
        (permission && !plan.secure && productionPlainHttpRead !== true)
      )
        return { state: "target-denied" };
      const connected = await connect(
        Object.freeze({
          address,
          port: plan.port,
          identity: plan.hostname,
          secure: plan.secure,
        }),
        signal,
      );
      channel = connected;
      const verified = () => {
        signal.throwIfAborted();
        const observed = connected.peer();
        return (
          canonicalIp(observed.address) === address && plan.allowsPeer(observed)
        );
      };
      if (permission && !(await permission.canContinue()))
        return { state: "read-denied" };
      if (!verified()) return { state: "peer-denied" };
      key = await readKey(instanceId, signal);
      if (permission && !(await permission.canContinue()))
        return { state: "read-denied" };
      if (!verified()) return { state: "peer-denied" };
      if (key === null || !validKey(key)) return { state: "key-unavailable" };
      const request: StatusRequest = Object.freeze({
        method: "GET",
        authority: plan.authority,
        path: plan.basePath + endpoint,
        headers: Object.freeze({
          Accept: "application/json",
          "X-Api-Key": key.toString("ascii"),
        }),
      });
      if (streamMovies) {
        if (!connected.exchangeMovieStream) return { state: "read-denied" };
        const projected = await connected.exchangeMovieStream(
          request,
          signal,
          (chunks, contentType) => {
            if (!acceptsArrStatusContentType(contentType))
              throw new Error("Unexpected content type");
            return streamMovies(chunks, signal);
          },
        );
        if (!permission || !(await permission.canContinue()))
          return { state: "read-denied" };
        signal.throwIfAborted();
        return projected;
      }
      const response = await connected.exchange(request, maxBytes, signal);
      if (permission && !(await permission.canContinue()))
        return { state: "read-denied" };
      signal.throwIfAborted();
      if (response.status !== 200) return arrStatusWithoutBody(response.status);
      if (!acceptsArrStatusContentType(response.contentType))
        return { state: "unexpected-service" };
      if (response.body.byteLength > maxBytes)
        return sizeLimit ?? { state: "unexpected-service" };
      return project(kind, response.body);
    } catch (error) {
      if (
        sizeLimit !== undefined &&
        error instanceof ArrReadBodyLimit &&
        acceptsArrStatusContentType(error.contentType) &&
        !signal.aborted &&
        (!permission || (await permission.canContinue().catch(() => false))) &&
        !signal.aborted
      )
        return sizeLimit;
      return { state: signal.aborted ? "timeout" : "unavailable" };
    } finally {
      key?.fill(0);
      try {
        channel?.close();
      } catch {
        // Never reflect peer, key, or transport details to the caller.
      }
    }
  };
}

/** Internal read-operations. Fixed paths selected by the trusted caller. */
export function createVerifiedArrStatus(options: Options) {
  return createVerifiedRead(options, "/api/v3/system/status", projectArrStatus);
}

export function createVerifiedArrVersionStatus(options: Options) {
  return createVerifiedRead(
    options,
    "/api/v3/system/status",
    projectArrVersionStatus,
  );
}
export function createVerifiedArrUpdates(
  options: Options,
  installedVersion: string,
  branch: ServiceBranch,
) {
  return createVerifiedRead(
    options,
    "/api/v3/update",
    (_kind, bytes) => projectArrUpdate(installedVersion, branch, bytes),
    maxArrUpdateBytes,
  );
}

/** Scheduler readiness is intentionally more conservative than reachability.
 * Only bounded projections leave the verified channel; no disk paths or
 * health messages are retained. Empty/unknown storage is not healthy. */
export function projectSchedulerHealth(bytes: Uint8Array) {
  try {
    const rows = z
      .array(z.object({ type: z.enum(["ok", "notice", "warning", "error"]) }))
      .max(256)
      .parse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      );
    return {
      state: rows.some((r) => r.type === "error") ? "blocked" : "observed",
    } as const;
  } catch {
    return { state: "unavailable" } as const;
  }
}
export function projectSchedulerStorage(bytes: Uint8Array) {
  try {
    const rows = z
      .array(
        z.object({
          freeSpace: z.number().int().nonnegative(),
          totalSpace: z.number().int().positive(),
        }),
      )
      .min(1)
      .max(256)
      .parse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      );
    return {
      state: rows.some(
        (r) => r.freeSpace > r.totalSpace || r.freeSpace / r.totalSpace < 0.05,
      )
        ? "blocked"
        : "observed",
    } as const;
  } catch {
    return { state: "unavailable" } as const;
  }
}
/** Supervision projection deliberately keeps warnings distinct from an
 * operational API. No provider messages, disk labels or paths are returned. */
export function projectSupervisionHealth(bytes: Uint8Array) {
  try {
    const rows = z
      .array(z.object({ type: z.enum(["ok", "notice", "warning", "error"]) }))
      .max(256)
      .parse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      );
    return {
      state: rows.some((r) => r.type === "error")
        ? "critical"
        : rows.some((r) => r.type === "warning")
          ? "warning"
          : "normal",
    } as const;
  } catch {
    return { state: "unavailable" } as const;
  }
}
export function projectSupervisionStorage(bytes: Uint8Array) {
  try {
    const rows = z
      .array(
        z.object({
          freeSpace: z.number().int().nonnegative(),
          totalSpace: z.number().int().positive(),
        }),
      )
      .min(1)
      .max(256)
      .parse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      );
    if (rows.some((r) => r.freeSpace > r.totalSpace))
      return { state: "unavailable" } as const;
    return {
      state: rows.some((r) => r.freeSpace / r.totalSpace < 0.05)
        ? "critical"
        : rows.some((r) => r.freeSpace / r.totalSpace < 0.1)
          ? "warning"
          : "normal",
    } as const;
  } catch {
    return { state: "unavailable" } as const;
  }
}
export function createVerifiedSupervisionHealth(options: Options) {
  return createVerifiedRead(
    options,
    "/api/v3/health",
    (_kind, bytes) => projectSupervisionHealth(bytes),
    128 * 1024,
  );
}
export function createVerifiedSupervisionStorage(options: Options) {
  return createVerifiedRead(
    options,
    "/api/v3/diskspace",
    (_kind, bytes) => projectSupervisionStorage(bytes),
    128 * 1024,
  );
}
export function createVerifiedSchedulerHealth(options: Options) {
  return createVerifiedRead(
    options,
    "/api/v3/health",
    (_kind, bytes) => projectSchedulerHealth(bytes),
    128 * 1024,
  );
}
export function createVerifiedSchedulerStorage(options: Options) {
  return createVerifiedRead(
    options,
    "/api/v3/diskspace",
    (_kind, bytes) => projectSchedulerStorage(bytes),
    128 * 1024,
  );
}
/** Queue is read via the exact approved Arr binding, not its download client. */
export function createVerifiedPrivateCommandStatusReader(options: Options) {
  return async (
    input: Input,
    receipt: LocalCommandReceipt,
    permission: ReadAdmission,
  ) => {
    if (
      !permission ||
      commandEvidenceEligibility(receipt) !== null ||
      receipt.nativeCommandId === null ||
      receipt.sourceId !== input.instanceId ||
      (input.kind === "Radarr") !== (receipt.target.kind === "film")
    )
      return null;
    const result = await createVerifiedRead(
      options,
      `/api/v3/command/${receipt.nativeCommandId}`,
      (_kind, bytes) =>
        projectPrivateCommandStatus(
          receipt,
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
        ),
      64 * 1024,
    )(input, permission);
    return result?.state === "observed" ? result : null;
  };
}

export function createVerifiedPrivateQueueReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    page: number,
    nativeId?: number,
    filters?: PrivateQueueFilters,
    observe?: (raw: unknown, value: z.infer<typeof privateQueueOutput>) => void,
  ) => {
    if (
      !permit ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > privateQueueMaxPage ||
      (nativeId !== undefined &&
        !privateMediaNativeId.safeParse(nativeId).success)
    )
      return { state: "unavailable" } as const;
    const query =
      filters === undefined
        ? undefined
        : privateQueueFilters.safeParse(filters);
    if (query && !query.success) return { state: "unavailable" } as const;
    const chosen = query?.data;
    const target =
      nativeId === undefined
        ? ""
        : input.kind === "Sonarr"
          ? (`&seriesIds=${nativeId}` as const)
          : (`&movieIds=${nativeId}` as const);
    const status =
      chosen?.nativeStatus === undefined
        ? ""
        : (`&status=${chosen.nativeStatus}` as const);
    const protocol =
      chosen?.protocol === undefined
        ? ""
        : (`&protocol=${chosen.protocol}` as const);
    const path: QueueReadPath = `/api/v3/queue?page=${page}&pageSize=25${target}${status}${protocol}`;
    const read = createVerifiedRead(
      options,
      path,
      (kind, body) => {
        const raw: unknown = JSON.parse(Buffer.from(body).toString("utf8"));
        const value = projectPrivateQueue(
          kind,
          page,
          raw,
          new Date(),
          nativeId,
          chosen,
        );
        if (value.state === "observed") observe?.(raw, value);
        return value;
      },
      maxPrivateQueueBytes,
    );
    const result = await read(input, permit);
    return result.state === "observed"
      ? result
      : ({ state: "unavailable" } as const);
  };
}

/** Native paged history. The caller cannot supply a path or download ID. */
export function createVerifiedPrivateHistoryReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    page: number,
    nativeId?: number,
    filters?: PrivateHistoryFilters,
    observe?: (
      raw: unknown,
      value: z.infer<typeof privateHistoryOutput>,
    ) => void,
    exactEpisodeId?: number,
  ) => {
    if (
      !permit ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > privateHistoryMaxPage ||
      (exactEpisodeId !== undefined &&
        (input.kind !== "Sonarr" ||
          nativeId === undefined ||
          !privateMediaNativeId.safeParse(exactEpisodeId).success)) ||
      (nativeId !== undefined &&
        !privateMediaNativeId.safeParse(nativeId).success)
    )
      return { state: "unavailable" } as const;
    const query =
      filters === undefined
        ? undefined
        : privateHistoryFilters.safeParse(filters);
    if (query && !query.success) return { state: "unavailable" } as const;
    const chosen = query?.data;
    const target =
      input.kind === "Sonarr"
        ? nativeId === undefined
          ? ("includeSeries=true&includeEpisode=true" as const)
          : exactEpisodeId === undefined
            ? (`includeSeries=true&includeEpisode=true&seriesIds=${nativeId}` as const)
            : (`includeSeries=true&includeEpisode=true&seriesIds=${nativeId}&episodeId=${exactEpisodeId}` as const)
        : nativeId === undefined
          ? ("includeMovie=true" as const)
          : (`includeMovie=true&movieIds=${nativeId}` as const);
    const event =
      chosen === undefined
        ? ""
        : (`&eventType=${historyNativeEventType(input.kind, chosen.event)}` as const);
    const endpoint: HistoryReadPath = `/api/v3/history?page=${page}&pageSize=25&sortKey=date&sortDirection=descending&${target}${event}`;
    const read = createVerifiedRead(
      options,
      endpoint,
      (kind, body) => {
        const raw: unknown = JSON.parse(Buffer.from(body).toString("utf8"));
        const value = projectPrivateHistory(
          kind,
          page,
          raw,
          new Date(),
          nativeId,
          chosen,
        );
        // A server which ignores the episode constraint must not accidentally
        // make an unrelated history page look like a proof about this episode.
        if (
          exactEpisodeId !== undefined &&
          value.state === "observed" &&
          value.rows.some(
            (row) =>
              row.media.kind !== "episode" ||
              row.media.seriesId !== nativeId ||
              row.media.episodeId !== exactEpisodeId,
          )
        )
          return { state: "unavailable" as const };
        if (value.state === "observed") observe?.(raw, value);
        return value;
      },
      maxPrivateHistoryBytes,
    );
    const result = await read(input, permit);
    return result.state === "observed"
      ? result
      : ({ state: "unavailable" } as const);
  };
}

/** Drill into the exact transfer of one freshly observed native event.
 * The caller supplies only a queue row or event/page selection; the native download ID
 * is resolved internally from that approved source and not returned. */
export function createVerifiedRelatedHistoryReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    page: number,
    anchor: PrivateTransferHistoryAnchor,
    observeQueue?: (
      value: Extract<z.infer<typeof privateQueueOutput>, { state: "observed" }>,
    ) => void,
  ) => {
    const selection = privateTransferHistoryAnchor.safeParse(anchor);
    const unavailable = { state: "unavailable" } as const;
    if (
      !permit ||
      !selection.success ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > privateHistoryMaxPage
    )
      return unavailable;
    let identity: ReturnType<typeof resolveHistoryTransferAnchor> = null;
    const selected = selection.data;
    const observed =
      "queueId" in selected
        ? await (async () => {
            const result = await createVerifiedPrivateQueueReader(options)(
              input,
              permit,
              selected.page,
              undefined,
              selected.filters,
              (raw) => {
                identity = resolveQueueTransferAnchor(
                  input.kind,
                  selected,
                  raw,
                );
              },
            );
            if (
              observeQueue !== undefined &&
              result.state === "observed" &&
              !permit.signal.aborted &&
              (await permit.canContinue())
            )
              observeQueue?.(result);
            return result;
          })()
        : await createVerifiedPrivateHistoryReader(options)(
            input,
            permit,
            selected.page,
            undefined,
            selected.filters,
            (raw) => {
              identity = resolveHistoryTransferAnchor(
                input.kind,
                selected,
                raw,
              );
            },
          );
    const target = identity as ReturnType<typeof resolveHistoryTransferAnchor>;
    if (
      observed.state !== "observed" ||
      !target ||
      permit.signal.aborted ||
      !(await permit.canContinue())
    )
      return unavailable;
    const media = target.media;
    const scope =
      media.kind === "movie"
        ? (`includeMovie=true&movieIds=${media.movieId}` as const)
        : (`includeSeries=true&includeEpisode=true&seriesIds=${media.seriesId}&episodeId=${media.episodeId}` as const);
    // readTransferIdentity has already validated the bounded opaque ID alphabet.
    const path =
      `/api/v3/history?page=${page}&pageSize=25&sortKey=date&sortDirection=descending&${scope}&downloadId=${encodeURIComponent(target.downloadId)}` as const;
    const result = await createVerifiedRead(
      options,
      path,
      (kind, body) =>
        projectRelatedTransferHistory(
          kind,
          page,
          selection.data,
          target,
          JSON.parse(Buffer.from(body).toString("utf8")),
        ),
      maxPrivateHistoryBytes,
    )(input, permit);
    return result.state === "observed" ? result : unavailable;
  };
}

/** Internal receipt observation: identity was selected from a fingerprint-
 * matched native event in this read, never from a caller parameter. */
export function createVerifiedReleaseTransferHistoryReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    transfer: ObservedReleaseTransfer,
    observe: (
      raw: unknown,
      value: z.infer<typeof privateHistoryOutput>,
    ) => void,
  ) => {
    const unavailable = { state: "unavailable" } as const;
    const { media, downloadId } = transfer.identity;
    if (
      !permit ||
      (input.kind === "Radarr") !== (media.kind === "movie") ||
      !/^[A-Za-z0-9_-]{1,128}$/u.test(downloadId) ||
      !(await permit.canContinue())
    )
      return unavailable;
    const scope =
      media.kind === "movie"
        ? (`includeMovie=true&movieIds=${media.movieId}` as const)
        : (`includeSeries=true&includeEpisode=true&seriesIds=${media.seriesId}&episodeId=${media.episodeId}` as const);
    const path =
      `/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&${scope}&downloadId=${encodeURIComponent(downloadId)}` as const;
    const result = await createVerifiedRead(
      options,
      path,
      (kind, body) => {
        const raw: unknown = JSON.parse(Buffer.from(body).toString("utf8"));
        const value = projectRelatedTransferHistory(
          kind,
          1,
          { page: 1, eventId: transfer.eventId },
          transfer.identity,
          raw,
        );
        if (value.state === "observed") observe(raw, value);
        return value;
      },
      maxPrivateHistoryBytes,
    )(input, permit);
    return result.state === "observed" ? result : unavailable;
  };
}

/** Native profile descriptions and ordering; never profile modification. */
export function createVerifiedPrivateQualityProfileReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    request: PrivateQualityProfileInput,
  ) => {
    const query = privateQualityProfileInput.safeParse(request);
    if (!permit || !query.success || query.data.source !== input.instanceId)
      return { state: "unavailable" } as const;
    const result = await createVerifiedRead(
      options,
      "/api/v3/qualityprofile",
      (kind, body) =>
        projectPrivateQualityProfiles(
          kind,
          query.data,
          JSON.parse(Buffer.from(body).toString("utf8")),
        ),
      maxArrProfileBytes,
    )(input, permit);
    return result.state === "observed"
      ? result
      : ({ state: "unavailable" } as const);
  };
}

/** One exact assigned profile/file observation. No release GET, search or write.
 * Read the native assignment and pointer before and after the file/profile;
 * compare profile detail again to avoid reporting a mixed configuration. */
export function createVerifiedPrivateQualityAssessmentReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    request: PrivateQualityProfileInput,
  ) => {
    const query = privateQualityProfileInput.safeParse(request);
    const unavailable = { state: "unavailable" } as const;
    if (
      !permit ||
      !query.success ||
      query.data.source !== input.instanceId ||
      !query.data.target
    )
      return unavailable;
    const target = query.data.target;
    if ((input.kind === "Radarr") !== (target.kind === "film"))
      return unavailable;
    const mediaPath: ArrReadPath =
      target.kind === "film"
        ? `/api/v3/movie/${target.movieId}`
        : `/api/v3/series/${target.seriesId}`;
    const bounded = (path: ArrReadPath) =>
      createVerifiedRead(
        options,
        path,
        (_kind, body) => ({
          state: "observed-native" as const,
          raw: JSON.parse(Buffer.from(body).toString("utf8")) as unknown,
        }),
        maxVerifiedArrReadBytes,
      )(input, permit);
    const assignment = async () => {
      const media = await bounded(mediaPath);
      if (media.state !== "observed-native") return null;
      if (target.kind === "film")
        return projectPrivateQualityAssignment(input.kind, target, media.raw);
      const episodes = await bounded(
        `/api/v3/episode?seriesId=${target.seriesId}`,
      );
      return episodes.state === "observed-native"
        ? projectPrivateQualityAssignment(
            input.kind,
            target,
            media.raw,
            episodes.raw,
          )
        : null;
    };
    const before = await assignment();
    if (!before) return unavailable;
    const readProfile = () =>
      createVerifiedPrivateQualityProfileReader(options)(input, permit, {
        source: query.data.source,
        profileId: before.profileId,
      });
    const first = await readProfile();
    if (first.state !== "observed") return unavailable;
    const pointer = before.pointer;
    let file: Parameters<typeof attachPrivateQualityAssessment>[3];
    if (pointer.state === "present") {
      const path: ArrReadPath =
        target.kind === "film"
          ? `/api/v3/moviefile/${pointer.fileId}`
          : `/api/v3/episodefile/${pointer.fileId}`;
      const raw = await bounded(path);
      const projected =
        raw.state === "observed-native"
          ? projectCurrentFile(before.target, pointer.fileId, raw.raw)
          : null;
      file = projected
        ? { state: "observed", file: projected }
        : {
            state:
              raw.state === "observed-native" ? "ambiguous" : "unavailable",
          };
    } else {
      file = { state: pointer.state };
    }
    const last = await readProfile();
    const after = await assignment();
    if (
      last.state !== "observed" ||
      !after ||
      JSON.stringify(first.selected) !== JSON.stringify(last.selected) ||
      JSON.stringify(before) !== JSON.stringify(after) ||
      !(await permit.canContinue())
    )
      return unavailable;
    return attachPrivateQualityAssessment(query.data.source, last, after, file);
  };
}

/** Explicit source-native wanted/cutoff review; never a search or command. */
export function createVerifiedPrivateWantedReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    request: PrivateWantedInput,
  ) => {
    const query = privateWantedInput.safeParse(request);
    if (!permit || !query.success || query.data.source !== input.instanceId)
      return { state: "unavailable" } as const;
    const value = query.data;
    const path =
      `/api/v3/wanted/${value.mode}?page=${value.page}&pageSize=25&monitored=${value.monitored}${input.kind === "Sonarr" ? "&includeSeries=true" : ""}` as const;
    const result = await createVerifiedRead(
      options,
      path,
      (kind, body) =>
        projectPrivateWanted(
          kind,
          value,
          JSON.parse(Buffer.from(body).toString("utf8")),
        ),
      maxVerifiedArrReadBytes,
    )(input, permit);
    return result.state === "observed"
      ? result
      : ({ state: "unavailable" } as const);
  };
}
/** Resolve exact catalogue coordinates with a normal bounded GET. */
export function createVerifiedPrivateReleaseTargetReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    target: IsolatedReleaseLookup,
  ) => {
    if (
      !permit ||
      !isolatedReleaseLookup.safeParse(target).success ||
      (input.kind === "Radarr") !== (target.kind === "film")
    )
      return null;
    const path: ArrReadPath =
      target.kind === "film"
        ? `/api/v3/movie/${target.movieId}`
        : `/api/v3/episode?seriesId=${target.seriesId}`;
    const result = await createVerifiedRead(
      options,
      path,
      (kind, body) => ({
        state: "release-target" as const,
        target: resolvePrivateReleaseTarget(
          kind,
          target,
          JSON.parse(Buffer.from(body).toString("utf8")),
        ),
      }),
      maxPrivateReleaseBytes,
    )(input, permit);
    return result.state === "release-target" ? result.target : null;
  };
}
/** Explicit metadata lookup only, not a local catalogue or release query.
 * First verify the actual service and pinned native contract. */
export function createVerifiedPrivateSonarrLookupReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    raw: unknown,
    captureAll = false,
  ) => {
    const query = privateSonarrLookupInput.safeParse(raw),
      path = privateSonarrLookupPath(raw);
    if (
      !permit ||
      !query.success ||
      !path ||
      input.kind !== "Sonarr" ||
      query.data.source !== input.instanceId
    )
      return null;
    const status = await createVerifiedArrStatus(options)(input, permit);
    if (status.state !== "reachable") return null;
    if (status.version !== privateSonarrLookupVersion)
      return { state: "incompatible" as const, source: input.instanceId };
    const result = await createVerifiedRead(
      { ...options, timeoutMs: privateSonarrLookupTimeoutMs },
      path,
      (_kind, body) => ({
        state: "lookup-result" as const,
        result: projectPrivateSonarrLookup(
          query.data,
          body,
          Date.now(),
          captureAll,
        ),
      }),
      maxPrivateSonarrLookupBytes,
    )(input, permit);
    return result.state === "lookup-result" ? result.result : null;
  };
}
export function createVerifiedPrivateRadarrLookupReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    raw: unknown,
    captureAll = false,
  ) => {
    const query = privateRadarrLookupInput.safeParse(raw),
      path = privateRadarrLookupPath(raw);
    if (
      !permit ||
      !query.success ||
      !path ||
      input.kind !== "Radarr" ||
      query.data.source !== input.instanceId
    )
      return null;
    const status = await createVerifiedArrStatus(options)(input, permit);
    if (status.state !== "reachable") return null;
    if (status.version !== privateRadarrLookupVersion)
      return { state: "incompatible" as const, source: input.instanceId };
    const result = await createVerifiedRead(
      { ...options, timeoutMs: privateRadarrLookupTimeoutMs },
      path,
      (_kind, body) => ({
        state: "lookup-result" as const,
        result: projectPrivateRadarrLookup(
          query.data,
          body,
          Date.now(),
          captureAll,
        ),
      }),
      maxPrivateRadarrLookupBytes,
    )(input, permit);
    return result.state === "lookup-result" ? result.result : null;
  };
}
/** A bounded read of the already-known local Radarr collection catalogue.
 * The current source and permission are rechecked through verified TLS for
 * both version observation and the selected local GET. No metadata refresh. */
export function createVerifiedPrivateRadarrCollectionsReader(options: Options) {
  return async (input: Input, permit: ReadAdmission, raw: unknown) => {
    const query = privateRadarrCollectionsInput.safeParse(raw),
      path = privateRadarrCollectionsPath(raw);
    if (
      !permit ||
      !query.success ||
      !path ||
      input.kind !== "Radarr" ||
      query.data.source !== input.instanceId
    )
      return null;
    const status = await createVerifiedArrStatus(options)(input, permit);
    if (status.state !== "reachable") return null;
    if (status.version !== privateRadarrCollectionsVersion)
      return { state: "incompatible" as const, source: input.instanceId };
    const result = await createVerifiedRead(
      { ...options, timeoutMs: privateRadarrCollectionsTimeoutMs },
      path,
      (_kind, body) => ({
        state: "collections-result" as const,
        result: projectPrivateRadarrCollections(query.data, body),
      }),
      maxPrivateRadarrCollectionsBytes,
    )(input, permit);
    return result.state === "collections-result" ? result.result : null;
  };
}

/**
 * Internal positive-only reconciliation observation. No provider lookup,
 * settings inference, search, admission or write. The caller must enforce
 * owner receipt and original active binding before calling this reader.
 */
export function createVerifiedRadarrMovieRegistrationObservation(
  options: Options,
) {
  return async (input: Input, permission: ReadAdmission, raw: unknown) => {
    const tmdb = privateRadarrMoviePreparationInput.shape.tmdbId.safeParse(raw);
    if (
      !tmdb.success ||
      !permission ||
      input.kind !== "Radarr" ||
      permission.signal.aborted ||
      !(await permission.canContinue())
    )
      return null;
    const status = await createVerifiedArrStatus(options)(input, permission);
    if (
      status.state !== "reachable" ||
      status.version !== privateRadarrLookupVersion ||
      !(await permission.canContinue())
    )
      return null;
    const observation = await createVerifiedRead(
      options,
      `/api/v3/movie?tmdbId=${tmdb.data}`,
      (_kind, body) => ({
        state: "movie-registration" as const,
        result: readExactRadarrRegistration(tmdb.data, body),
      }),
      256 * 1024,
    )(input, permission);
    if (
      observation.state !== "movie-registration" ||
      observation.result?.state !== "existing" ||
      permission.signal.aborted ||
      !(await permission.canContinue())
    )
      return null;
    return {
      tmdbId: tmdb.data,
      nativeMovieId: observation.result.movie.nativeId,
      observedAtMs: Date.now(),
    };
  };
}

/** Exact, read-only current movie monitoring and unchanged-setting evidence.
 * The write capability remains separate and can only use a fresh observation. */
export function createVerifiedRadarrMovieMonitoringEvidenceReader(
  options: Options,
) {
  return async (input: Input, permission: ReadAdmission, raw: unknown) => {
    const target = movieMonitoringTarget.safeParse(raw);
    if (
      !target.success ||
      !permission ||
      input.kind !== "Radarr" ||
      target.data.source !== input.instanceId ||
      permission.signal.aborted ||
      !(await permission.canContinue())
    )
      return null;
    const status = await createVerifiedArrStatus(options)(input, permission);
    if (
      status.state !== "reachable" ||
      status.version !== movieMonitoringNativeVersion ||
      !(await permission.canContinue())
    )
      return null;
    const observation = await createVerifiedRead(
      options,
      `/api/v3/movie?tmdbId=${target.data.tmdbId}`,
      (_kind, body) => ({
        state: "movie-monitoring-evidence" as const,
        result: readExactRadarrMovieMonitoring(target.data, body),
      }),
      256 * 1024,
    )(input, permission);
    return observation.state === "movie-monitoring-evidence" &&
      observation.result &&
      !permission.signal.aborted &&
      (await permission.canContinue())
      ? observation.result
      : null;
  };
}

/** Exact local registration verification for one cached lookup candidate. No
 * metadata lookup, no profile/folder/tag reads, no write or release search. */
export function createVerifiedLookupPresenceReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    candidateId: number,
  ): Promise<LookupPresence | null> => {
    if (
      !Number.isSafeInteger(candidateId) ||
      candidateId <= 0 ||
      candidateId > 2147483647 ||
      !permit ||
      !(await permit.canContinue())
    )
      return null;
    const unavailable = { state: "unavailable" as const, candidateId };
    const status = await createVerifiedArrStatus(options)(input, permit);
    if (
      status.state !== "reachable" ||
      status.version !==
        (input.kind === "Radarr"
          ? privateRadarrLookupVersion
          : privateSonarrLookupVersion)
    )
      return unavailable;
    const observation =
      input.kind === "Radarr"
        ? await createVerifiedRead(
            options,
            `/api/v3/movie?tmdbId=${candidateId}`,
            (_k, body) => ({
              state: "radarr-presence" as const,
              result: readExactRadarrRegistration(candidateId, body),
            }),
            256 * 1024,
          )(input, permit)
        : await createVerifiedRead(
            options,
            `/api/v3/series?tvdbId=${candidateId}`,
            (_k, body) => ({
              state: "sonarr-presence" as const,
              result: readExactSonarrRegistration(candidateId, body),
            }),
            256 * 1024,
          )(input, permit);
    if (permit.signal.aborted || !(await permit.canContinue())) return null;
    const observedAtMs = Date.now();
    if (
      observation.state === "radarr-presence" ||
      observation.state === "sonarr-presence"
    ) {
      if (observation.result?.state === "not-observed")
        return { state: "not-observed", candidateId, observedAtMs };
      if (
        observation.state === "radarr-presence" &&
        observation.result?.state === "existing"
      ) {
        const { nativeId, profileId, monitored, fileState, quality } =
          observation.result.movie;
        const parsed = lookupPresence.safeParse({
          state: "registered",
          candidateId,
          observedAtMs,
          nativeId,
          profileId,
          monitored,
          fileState,
          quality,
        });
        return parsed.success ? parsed.data : unavailable;
      }
      if (
        observation.state === "sonarr-presence" &&
        observation.result?.state === "existing"
      ) {
        const { nativeId, profileId, monitored } = observation.result.series;
        return {
          state: "registered",
          candidateId,
          observedAtMs,
          nativeId,
          profileId,
          monitored,
          fileState: "unknown",
          quality: null,
        };
      }
    }
    return unavailable;
  };
}

/** Exact, consultative new-movie preparation. Get current registration before
 * provider or reference reads; every GET uses the same revocable binding. */
export function createVerifiedSonarrSeriesPreparationReader(options: Options) {
  return async (input: Input, permit: ReadAdmission, raw: unknown) => {
    const parsed = privateSonarrSeriesPreparationInput.safeParse(raw);
    if (
      !permit ||
      !parsed.success ||
      input.kind !== "Sonarr" ||
      parsed.data.source !== input.instanceId
    )
      return null;
    const request = parsed.data;
    const base = { source: request.source, tvdbId: request.tvdbId };
    const status = await createVerifiedArrStatus(options)(input, permit);
    if (status.state !== "reachable")
      return { state: "unavailable" as const, ...base };
    if (status.version !== privateSonarrLookupVersion)
      return { state: "incompatible" as const, ...base };
    const registrationResult = await createVerifiedRead(
      options,
      `/api/v3/series?tvdbId=${request.tvdbId}`,
      (_k, body) => ({
        state: "series-registration" as const,
        result: readExactSonarrRegistration(request.tvdbId, body),
      }),
      256 * 1024,
    )(input, permit);
    if (
      registrationResult.state !== "series-registration" ||
      registrationResult.result === null
    )
      return { state: "unavailable" as const, ...base };
    const registration = registrationResult.result;
    if (registration.state === "existing")
      return projectSonarrSeriesPreparation(request, registration, null, null);
    const lookupRequest = {
      source: request.source,
      query: { mode: "tvdb" as const, id: request.tvdbId },
    };
    const lookupPath = privateSonarrLookupPath(lookupRequest);
    if (!lookupPath || !(await permit.canContinue())) return null;
    const meta = await createVerifiedRead(
      { ...options, timeoutMs: privateSonarrLookupTimeoutMs },
      lookupPath,
      (_k, body) => ({
        state: "lookup-result" as const,
        result: projectPrivateSonarrLookup(lookupRequest, body),
      }),
      maxPrivateSonarrLookupBytes,
    )(input, permit);
    if (meta.state !== "lookup-result")
      return { state: "unavailable" as const, ...base };
    const preview = projectSonarrSeriesPreparation(
      request,
      registration,
      meta.result,
      { profiles: [], folders: [], tags: [] },
    );
    if (
      preview === null ||
      !(
        preview.state === "choose-settings" ||
        preview.state === "settings-unavailable"
      )
    )
      return preview;
    const readBytes = (path: ArrReadPath, limit: number) =>
      createVerifiedRead(
        options,
        path,
        (_k, body) => ({ state: "reference-bytes" as const, body }),
        limit,
      )(input, permit);
    const profiles = await readBytes("/api/v3/qualityprofile", 256 * 1024);
    if (profiles.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const folders = await readBytes("/api/v3/rootfolder", maxArrStatusBytes);
    if (folders.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const tags = await readBytes("/api/v3/tag", 128 * 1024);
    if (tags.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const refs = readSonarrPreparationReferences(
      profiles.body,
      folders.body,
      tags.body,
    );
    return projectSonarrSeriesPreparation(
      request,
      registration,
      meta.result,
      refs,
    );
  };
}
export function createVerifiedRadarrMoviePreparationReader(options: Options) {
  return async (input: Input, permit: ReadAdmission, raw: unknown) => {
    const parsed = privateRadarrMoviePreparationInput.safeParse(raw);
    if (
      !permit ||
      !parsed.success ||
      input.kind !== "Radarr" ||
      parsed.data.source !== input.instanceId
    )
      return null;
    const request = parsed.data;
    const base = { source: request.source, tmdbId: request.tmdbId };
    const status = await createVerifiedArrStatus(options)(input, permit);
    if (status.state !== "reachable")
      return { state: "unavailable" as const, ...base };
    if (status.version !== privateRadarrLookupVersion)
      return { state: "incompatible" as const, ...base };
    const registrationResult = await createVerifiedRead(
      options,
      `/api/v3/movie?tmdbId=${request.tmdbId}`,
      (_k, body) => ({
        state: "movie-registration" as const,
        result: readExactRadarrRegistration(request.tmdbId, body),
      }),
      256 * 1024,
    )(input, permit);
    if (
      registrationResult.state !== "movie-registration" ||
      registrationResult.result === null
    )
      return { state: "unavailable" as const, ...base };
    const registration = registrationResult.result;
    if (registration.state === "existing")
      return projectRadarrMoviePreparation(request, registration, null, null);
    const lookupRequest = {
      source: request.source,
      query: { mode: "tmdb" as const, id: request.tmdbId },
    };
    const lookupPath = privateRadarrLookupPath(lookupRequest);
    if (!lookupPath || !(await permit.canContinue())) return null;
    const meta = await createVerifiedRead(
      { ...options, timeoutMs: privateRadarrLookupTimeoutMs },
      lookupPath,
      (_k, body) => ({
        state: "lookup-result" as const,
        result: projectPrivateRadarrLookup(lookupRequest, body),
      }),
      maxPrivateRadarrLookupBytes,
    )(input, permit);
    if (meta.state !== "lookup-result")
      return { state: "unavailable" as const, ...base };
    const preview = projectRadarrMoviePreparation(
      request,
      registration,
      meta.result,
      { profiles: [], folders: [], tags: [] },
    );
    if (
      preview === null ||
      !(
        preview.state === "choose-settings" ||
        preview.state === "settings-unavailable"
      )
    )
      return preview;
    const readBytes = (path: ArrReadPath, limit: number) =>
      createVerifiedRead(
        options,
        path,
        (_k, body) => ({ state: "reference-bytes" as const, body }),
        limit,
      )(input, permit);
    const profiles = await readBytes("/api/v3/qualityprofile", 256 * 1024);
    if (profiles.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const folders = await readBytes("/api/v3/rootfolder", maxArrStatusBytes);
    if (folders.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const tags = await readBytes("/api/v3/tag", 128 * 1024);
    if (tags.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const refs = readRadarrPreparationReferences(
      profiles.body,
      folders.body,
      tags.body,
    );
    return projectRadarrMoviePreparation(
      request,
      registration,
      meta.result,
      refs,
    );
  };
}
/** Only the explicit interactive Arr GET has the longer search budget. */
export function createVerifiedPrivateReleaseReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    target: IsolatedReleaseTarget,
    // Optional internal observer. Never pass request-provided callbacks here.
    // The projected observation remains the sole result of this reader.
    observeFresh?: (raw: unknown, observedAt: number) => void,
  ) => {
    if (
      !permit ||
      !isolatedReleaseTarget.safeParse(target).success ||
      (input.kind === "Radarr") !== (target.kind === "film")
    )
      return null;
    const path: ArrReadPath =
      target.kind === "film"
        ? `/api/v3/release?movieId=${target.movieId}`
        : `/api/v3/release?episodeId=${target.episodeId}`;
    const result = await createVerifiedRead(
      { ...options, timeoutMs: privateReleaseSearchTimeoutMs },
      path,
      (_kind, body) => {
        const raw: unknown = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(body),
        );
        const observation = projectPrivateReleaseObservation(target, raw);
        return {
          state: "release-observed" as const,
          observation,
          ...(observeFresh && observation
            ? { fresh: { raw, observedAt: Date.now() } }
            : {}),
        };
      },
      maxPrivateReleaseBytes,
    )(input, permit);
    if (result.state !== "release-observed") return null;
    if (observeFresh && result.fresh) {
      if (permit.signal.aborted || !(await permit.canContinue())) return null;
      if (permit.signal.aborted) return null;
      observeFresh(result.fresh.raw, result.fresh.observedAt);
    }
    return result.observation;
  };
}

/** Resolve the current file by the exact verified native media coordinates.
 * The file ID is derived only from the authorized Arr response; never from
 * a Web/MCP input or an untrusted file path. */
export function createVerifiedPrivateCurrentFileReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    target: IsolatedReleaseTarget,
  ) => {
    if (
      !permit ||
      !isolatedReleaseTarget.safeParse(target).success ||
      (input.kind === "Radarr") !== (target.kind === "film")
    )
      return { state: "unavailable" } as const;
    const targetPath: ArrReadPath =
      target.kind === "film"
        ? `/api/v3/movie/${target.movieId}`
        : `/api/v3/episode?seriesId=${target.seriesId}`;
    const pointerRead = createVerifiedRead(
      options,
      targetPath,
      (_kind, body) => ({
        state: "pointer" as const,
        value: resolveCurrentFilePointer(
          target,
          JSON.parse(Buffer.from(body).toString("utf8")),
        ),
      }),
      maxPrivateReleaseBytes,
    );
    const before = await pointerRead(input, permit);
    if (before.state !== "pointer") return { state: "unavailable" } as const;
    if (before.value.state !== "present")
      return { state: before.value.state } as const;
    const fileId = before.value.fileId;
    const filePath: ArrReadPath =
      target.kind === "film"
        ? `/api/v3/moviefile/${fileId}`
        : `/api/v3/episodefile/${fileId}`;
    const file = await createVerifiedRead(
      options,
      filePath,
      (_kind, body) => ({
        state: "file" as const,
        value: projectCurrentFile(
          target,
          fileId,
          JSON.parse(Buffer.from(body).toString("utf8")),
        ),
      }),
      maxPrivateReleaseBytes,
    )(input, permit);
    if (file.state !== "file") return { state: "unavailable" } as const;
    if (file.value === null) return { state: "ambiguous" } as const;
    const after = await pointerRead(input, permit);
    if (after.state !== "pointer") return { state: "unavailable" } as const;
    if (after.value.state === "ambiguous")
      return { state: "ambiguous" } as const;
    if (after.value.state !== "present" || after.value.fileId !== fileId)
      return { state: "changed" } as const;
    if (!(await permit.canContinue())) return { state: "unavailable" } as const;
    return {
      state: "observed",
      file: file.value,
      observedAt: new Date().toISOString(),
    } as const;
  };
}

/** Exact native resource, never an arbitrary URL or a lookup by title. */
export function createVerifiedPrivateMediaEvidenceReader(options: Options) {
  return async (input: Input, permit: ReadAdmission, nativeId: number) => {
    if (!permit || !privateMediaNativeId.safeParse(nativeId).success)
      return null;
    const endpoint: ArrReadPath =
      input.kind === "Sonarr"
        ? `/api/v3/series/${nativeId}`
        : `/api/v3/movie/${nativeId}`;
    const result = await createVerifiedRead(
      options,
      endpoint,
      (kind, body) => ({
        state: "media-observed" as const,
        media: projectPrivateMediaEvidence(
          kind,
          nativeId,
          JSON.parse(Buffer.from(body).toString("utf8")),
        ),
      }),
      maxPrivateHistoryBytes,
    )(input, permit);
    return result.state === "media-observed" ? result.media : null;
  };
}

/** One exact numeric series observed through the approved Sonarr source. */
export function createVerifiedPrivateSonarrEpisodeReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    seriesId: number,
    includeFileDetails = false,
  ) => {
    if (
      !permit ||
      input.kind !== "Sonarr" ||
      !isPrivateSonarrSeriesId(seriesId)
    )
      return null;
    const read = createVerifiedRead(
      options,
      includeFileDetails
        ? `/api/v3/episode?seriesId=${seriesId}&includeEpisodeFile=true`
        : `/api/v3/episode?seriesId=${seriesId}`,
      (_kind, bytes) => ({
        state: "episodes" as const,
        episodes: projectPrivateSonarrEpisodes(
          seriesId,
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
          includeFileDetails,
        ),
      }),
      maxPrivateSonarrEpisodeBytes,
    );
    const result = await read(input, permit);
    return result.state === "episodes" ? result.episodes : null;
  };
}

/** Deliberate read-only exact sample. The parent resource is checked before
 * and after the complete bounded episode list. No monitoring write grant is
 * required; every GET uses the existing live read admission and source key. */
export function createVerifiedPrivateSonarrMonitoringSampleReader(
  options: Options,
) {
  const parent = z.object({
    id: z.int().positive().max(2147483647),
    tvdbId: z.int().positive().max(2147483647),
    monitored: z.boolean(),
    monitorNewItems: z.enum(["all", "none"]).nullable().catch(null),
  });
  return async (
    input: Input,
    permit: ReadAdmission,
    seriesId: number,
    tvdbId: number,
  ) => {
    if (
      !permit ||
      input.kind !== "Sonarr" ||
      !isPrivateSonarrSeriesId(seriesId) ||
      !isPrivateSonarrSeriesId(tvdbId)
    )
      return null;
    const readParent = createVerifiedRead(
      options,
      `/api/v3/series/${seriesId}`,
      (_kind, bytes) => {
        const row = parent.safeParse(
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
        );
        return {
          state: "parent" as const,
          value:
            row.success &&
            row.data.id === seriesId &&
            row.data.tvdbId === tvdbId
              ? row.data
              : null,
        };
      },
      maxArrStatusBytes,
    );
    const first = await readParent(input, permit);
    if (
      first.state !== "parent" ||
      !first.value ||
      !(await permit.canContinue())
    )
      return null;
    const episodeRead = createVerifiedRead(
      options,
      `/api/v3/episode?seriesId=${seriesId}`,
      (_kind, bytes) => ({
        state: "summary-episodes" as const,
        value: projectPrivateSonarrEpisodes(
          seriesId,
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
          false,
          true,
        ),
      }),
      maxPrivateSonarrEpisodeBytes,
    );
    const episodes = await episodeRead(input, permit);
    if (
      episodes.state !== "summary-episodes" ||
      !episodes.value ||
      !(await permit.canContinue())
    )
      return null;
    const last = await readParent(input, permit);
    if (
      last.state !== "parent" ||
      !last.value ||
      JSON.stringify(first.value) !== JSON.stringify(last.value) ||
      !(await permit.canContinue())
    )
      return null;
    return {
      seriesId,
      tvdbId,
      beforeMonitored: first.value.monitored,
      afterMonitored: last.value.monitored,
      monitorNewItems: first.value.monitorNewItems,
      episodes: episodes.value,
    };
  };
}

/** One bounded calendar read, not one episode lookup per catalogue entry. */
export function createVerifiedPrivateSonarrCalendarReader(options: Options) {
  return async (input: Input, permit: ReadAdmission, requested: unknown) => {
    if (!permit || input.kind !== "Sonarr") return null;
    const window = privateSonarrCalendarWindow.safeParse(requested);
    if (!window.success) return null;
    const endpoint = privateSonarrCalendarPath(window.data);
    if (endpoint === null) return null;
    const read = createVerifiedRead(
      options,
      endpoint,
      (_kind, bytes) => ({
        state: "calendar" as const,
        rows: projectPrivateSonarrCalendar(
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
          window.data,
        ),
      }),
      maxPrivateSonarrCalendarBytes,
    );
    const result = await read(input, permit);
    return result.state === "calendar" ? result.rows : null;
  };
}

/** Exact read-only calendar observation, for the opt-in collector only. */
export function createVerifiedNativeCalendarObservationReader(
  options: Options,
) {
  return async (
    input: Input,
    permit: ReadAdmission,
    window: CalendarObservationWindow,
  ) => {
    if (!permit || (input.kind !== "Sonarr" && input.kind !== "Radarr"))
      return null;
    const endpoint = privateNativeCalendarObservationPath(input.kind, window);
    if (endpoint === null) return null;
    const result = await createVerifiedRead(
      options,
      endpoint,
      (kind, body) => ({
        state: "native-calendar-observed" as const,
        rows: projectPrivateNativeCalendarObservation(
          kind,
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)),
          window,
        ),
      }),
      maxNativeCalendarObservationBytes,
    )(input, permit);
    return result.state === "native-calendar-observed" ? result.rows : null;
  };
}

function verifiedReferenceReaders(options: Options) {
  const profiles = createVerifiedRead(
    options,
    "/api/v3/qualityprofile",
    (_kind, bytes) => ({
      state: "references" as const,
      rows: readArrProfiles(bytes),
    }),
    maxArrProfileBytes,
  );
  const folders = createVerifiedRead(
    options,
    "/api/v3/rootfolder",
    (_kind, bytes) => ({
      state: "references" as const,
      rows: readArrRootFolders(bytes),
    }),
  );
  return { profiles, folders };
}

export function createVerifiedArrReferences(options: Options) {
  const { profiles, folders } = verifiedReferenceReaders(options);
  return async (input: Input) => {
    const [profileResult, folderResult] = await Promise.all([
      profiles(input),
      folders(input),
    ]);
    return profileResult.state === "references" &&
      profileResult.rows !== null &&
      folderResult.state === "references" &&
      folderResult.rows !== null
      ? { profiles: profileResult.rows, folders: folderResult.rows }
      : null;
  };
}

/** Recipe-only references for one already approved HTTPS draft. Each endpoint
 * has its own verified connection and can fail independently. Permission
 * withdrawal hides both arrays, including any earlier successful read. */
export function createVerifiedArrFixtureReferences(options: Options) {
  const { profiles, folders } = verifiedReferenceReaders(options);
  return async (input: Input, permit: ReadAdmission) => {
    try {
      if (!permit) return null;
      let denied = false;
      const guarded = {
        signal: permit.signal,
        canContinue: async () => {
          if (denied || permit.signal.aborted) return false;
          try {
            denied = !(await permit.canContinue()) || permit.signal.aborted;
            return !denied;
          } catch {
            denied = true;
            return false;
          }
        },
      };
      if (!(await guarded.canContinue())) return null;
      const profileResult = await profiles(input, guarded);
      if (denied || permit.signal.aborted) return null;
      const folderResult = await folders(input, guarded);
      if (!(await guarded.canContinue())) return null;
      return {
        profiles:
          profileResult.state === "references" && profileResult.rows !== null
            ? ({ state: "available", rows: profileResult.rows } as const)
            : ({ state: "unavailable" } as const),
        folders:
          folderResult.state === "references" && folderResult.rows !== null
            ? ({ state: "available", rows: folderResult.rows } as const)
            : ({ state: "unavailable" } as const),
      };
    } catch {
      return null;
    }
  };
}

/** Test catalogue reader. Uses the same admitted, verified channel as status
 * and references, including a fresh peer check for this separate request.
 * No arbitrary path, media mutations or fallback are accepted. */
const privateCatalogueRow = z.object({
  id: z.int().positive(),
  title: z.string().trim().min(1).max(160),
  year: z.union([z.literal(0), z.int().min(1800).max(9999)]),
  monitored: z.boolean(),
});

// Invalid or absent identity evidence must not hide an otherwise readable copy.
const privateCanonicalId = z
  .int()
  .positive()
  .max(2_147_483_647)
  .optional()
  .catch(undefined);
const privateImdbId = z
  .string()
  .regex(/^tt[0-9]{7,12}$/u)
  .optional()
  .catch(undefined);

const privateSeriesRow = privateCatalogueRow
  .extend({
    tvdbId: privateCanonicalId,
    imdbId: privateImdbId,
    statistics: z
      .object({ episodeFileCount: z.int().min(0).max(2_147_483_647) })
      .optional()
      .catch(undefined),
  })
  .transform(({ statistics, tvdbId, imdbId, ...row }) => ({
    ...row,
    ...(tvdbId === undefined ? {} : { canonicalId: tvdbId }),
    ...(imdbId === undefined ? {} : { imdbId }),
    ...(statistics === undefined
      ? {}
      : { reportedEpisodeFiles: statistics.episodeFileCount }),
  }));

const privateFileSize = z.int().positive().optional().catch(undefined);
const privateFileQuality = z
  .object({
    quality: z.object({ resolution: z.literal([480, 576, 720, 1080, 2160]) }),
  })
  .optional()
  .catch(undefined);
const privateMovieFile = z
  .object({
    id: z.int().positive(),
    movieId: z.int().positive(),
    size: privateFileSize,
    quality: privateFileQuality,
  })
  .optional()
  .catch(undefined);

const privateMovieRow = privateCatalogueRow
  .extend({
    hasFile: z.boolean(),
    tmdbId: privateCanonicalId,
    imdbId: privateImdbId,
    movieFileId: privateCanonicalId,
    movieFile: privateMovieFile,
    inCinemas: z.unknown().optional(),
    digitalRelease: z.unknown().optional(),
    physicalRelease: z.unknown().optional(),
  })
  .transform(
    ({
      tmdbId,
      imdbId,
      movieFileId,
      movieFile,
      inCinemas,
      digitalRelease,
      physicalRelease,
      ...row
    }) => {
      const file =
        row.hasFile &&
        movieFile?.id === movieFileId &&
        movieFile?.movieId === row.id
          ? movieFile
          : undefined;
      const releaseDates = projectPrivateMovieReleaseDates(
        inCinemas,
        digitalRelease,
        physicalRelease,
      );
      const resolution = file?.quality?.quality.resolution;
      return {
        ...row,
        ...(tmdbId === undefined ? {} : { canonicalId: tmdbId }),
        ...(imdbId === undefined ? {} : { imdbId }),
        ...(resolution === undefined ? {} : { reportedResolution: resolution }),
        ...(file?.size === undefined ? {} : { reportedFileBytes: file.size }),
        ...(releaseDates === undefined ? {} : { releaseDates }),
      };
    },
  );

/** Internal opt-in; regular Web and MCP readers are unchanged. */
export function createVerifiedRadarrStreamProbe(
  options: Options,
  includeLibraryMetadata = false,
) {
  return createVerifiedRead(
    options,
    "/api/v3/movie",
    (): never => {
      throw new Error("Streaming channel required");
    },
    maxPrivateCatalogueBytes,
    undefined,
    async (chunks, signal) => ({
      state: "movies-streamed" as const,
      movies: await projectBoundedMovieStream(
        chunks,
        (value) => {
          const row = privateMovieRow.safeParse(value);
          return row.success
            ? includeLibraryMetadata
              ? { ...row.data, ...readLibraryRowMetadata(value, "radarr") }
              : row.data
            : null;
        },
        signal,
      ),
    }),
  );
}

function readBoundedCatalogue<T extends { id: number }>(
  row: z.ZodType<T>,
  raw: unknown,
) {
  if (!Array.isArray(raw) || raw.length > maxPrivateCatalogueRows) return null;
  const parsed = z.array(row).safeParse(raw);
  if (!parsed.success) return null;
  return new Set(parsed.data.map(({ id }) => id)).size === parsed.data.length
    ? parsed.data
    : null;
}

function boundedCatalogueWithLibraryMetadata<T extends { id: number }>(
  row: z.ZodType<T>,
  raw: unknown,
  kind: "radarr" | "sonarr",
  include: boolean,
) {
  const parsed = readBoundedCatalogue(row, raw);
  return parsed && include
    ? parsed.map((value, i) => ({
        ...value,
        ...readLibraryRowMetadata((raw as unknown[])[i], kind),
      }))
    : parsed;
}
function createVerifiedCatalogueRead(
  options: Options,
  contract: "fixture" | "private-web" = "fixture",
  includeLibraryMetadata = false,
) {
  const maxCatalogueBytes =
    contract === "private-web" ? maxPrivateCatalogueBytes : 256 * 1024;
  const limit = { state: "catalogue-too-large" as const };
  const sizeLimit = contract === "private-web" ? limit : undefined;
  function readRows(bytes: Uint8Array): unknown {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  }
  const series = createVerifiedRead(
    options,
    "/api/v3/series",
    (_kind, bytes) => {
      const input = readRows(bytes);
      if (
        sizeLimit &&
        Array.isArray(input) &&
        input.length > maxPrivateCatalogueRows
      )
        return sizeLimit;
      const rows =
        contract === "private-web"
          ? boundedCatalogueWithLibraryMetadata(
              privateSeriesRow,
              input,
              "sonarr",
              includeLibraryMetadata,
            )
          : (readDemoSeriesResult({ series: input })?.series ?? null);
      return {
        state: "series" as const,
        library: rows === null ? null : { series: rows },
      };
    },
    maxCatalogueBytes,
    sizeLimit,
  );
  const movies = createVerifiedRead(
    options,
    "/api/v3/movie",
    (_kind, bytes) => {
      const input = readRows(bytes);
      if (
        sizeLimit &&
        Array.isArray(input) &&
        input.length > maxPrivateCatalogueRows
      )
        return sizeLimit;
      const rows =
        contract === "private-web"
          ? boundedCatalogueWithLibraryMetadata(
              privateMovieRow,
              input,
              "radarr",
              includeLibraryMetadata,
            )
          : (readDemoMoviesResult({ movies: input })?.movies ?? null);
      return {
        state: "movies" as const,
        library: rows === null ? null : { movies: rows },
      };
    },
    maxCatalogueBytes,
    sizeLimit,
  );
  return async (input: Input, permit: ReadAdmission) => {
    if (!permit) return null;
    switch (input.kind) {
      case "Sonarr": {
        const result = await series(input, permit);
        if (result.state === "catalogue-too-large") return result;
        return result.state === "series" && result.library !== null
          ? ({ kind: "sonarr", library: result.library } as const)
          : null;
      }
      case "Radarr": {
        const result = await movies(input, permit);
        if (result.state === "catalogue-too-large") return result;
        return result.state === "movies" && result.library !== null
          ? ({ kind: "radarr", library: result.library } as const)
          : null;
      }
      default:
        return null;
    }
  };
}

export function createVerifiedArrFixtureCatalogue(
  options: Options,
  contract: "fixture" | "private-web" = "fixture",
) {
  const read = createVerifiedCatalogueRead(options, contract);
  return async (input: Input, permit: ReadAdmission) => {
    const result = await read(input, permit);
    return result && "kind" in result ? result : null;
  };
}

export function createVerifiedPrivateWebCatalogue(
  options: Options,
  includeLibraryMetadata = false,
) {
  return createVerifiedCatalogueRead(
    options,
    "private-web",
    includeLibraryMetadata,
  );
}

/** Side-effect-free identity reading for the isolated addition preview. */
export function createVerifiedArrFixtureRegistration(options: Options) {
  const read = (
    kind: "sonarr" | "radarr",
    path: "/api/v3/series" | "/api/v3/movie",
  ) =>
    createVerifiedRead(
      options,
      path,
      (_kind, bytes) => ({
        state: "registration" as const,
        rows: projectFixtureRegistrationRows(
          kind,
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
        ),
      }),
      256 * 1024,
    );
  const series = read("sonarr", "/api/v3/series");
  const movies = read("radarr", "/api/v3/movie");
  return async (input: Input, permit: ReadAdmission) => {
    if (!permit || (input.kind !== "Sonarr" && input.kind !== "Radarr"))
      return null;
    const result = await (input.kind === "Sonarr" ? series : movies)(
      input,
      permit,
    );
    return result.state === "registration" ? result.rows : null;
  };
}

/** Compare one identity against a bounded test catalogue with a fixed GET path. */
export function createVerifiedArrFixturePresence(
  options: Options,
  target: unknown,
) {
  const branch = (path: "/api/v3/series" | "/api/v3/movie") =>
    createVerifiedRead(
      options,
      path,
      (_kind, bytes) => ({
        state: "presence" as const,
        value: projectFixtureTitlePresence(
          target,
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
        ),
      }),
      256 * 1024,
    );
  const series = branch("/api/v3/series");
  const movies = branch("/api/v3/movie");
  return async (input: Input, permit: ReadAdmission) => {
    if (!permit || (input.kind !== "Sonarr" && input.kind !== "Radarr"))
      return null;
    const current = await (input.kind === "Sonarr" ? series : movies)(
      input,
      permit,
    );
    return current.state === "presence" ? current.value : null;
  };
}

/** Read the existing catalogue only; the user query is filtered in memory
 * and is never part of a URL sent to the source. */
export function createVerifiedPrivateCatalogueRows(options: Options) {
  const branch = (
    kind: "sonarr" | "radarr",
    path: "/api/v3/series" | "/api/v3/movie",
  ) =>
    createVerifiedRead(
      options,
      path,
      (_kind, bytes) => ({
        state: "selection" as const,
        rows: projectPrivateCatalogueRows(
          kind,
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
        ),
      }),
      256 * 1024,
    );
  const sonarr = branch("sonarr", "/api/v3/series");
  const radarr = branch("radarr", "/api/v3/movie");
  return async (input: Input, permit: ReadAdmission) => {
    const current = await (input.kind === "Sonarr" ? sonarr : radarr)(
      input,
      permit,
    );
    return current.state === "selection" ? current.rows : null;
  };
}

const sortedJson = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sortedJson)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([k, v]) => [k, sortedJson(v)]),
        )
      : value;
/** Only an exact positive metadata identity and a currently absent native
 * registration can yield internal evidence. The private root path and native
 * selected profile digest are never returned by a public reader. */
export function createVerifiedRadarrMovieAdditionEvidenceReader(
  options: Options,
) {
  return async (
    input: Input,
    permit: ReadAdmission,
    raw: unknown,
  ): Promise<MovieAdditionEvidence | null> => {
    const parsed = movieAdditionIntent.safeParse(raw);
    if (
      !permit ||
      !parsed.success ||
      input.kind !== "Radarr" ||
      parsed.data.source !== input.instanceId ||
      !(await permit.canContinue())
    )
      return null;
    const intent = parsed.data;
    const status = await createVerifiedArrStatus(options)(input, permit);
    if (
      status.state !== "reachable" ||
      status.version !== privateRadarrLookupVersion ||
      !(await permit.canContinue())
    )
      return null;
    const registration = await createVerifiedRead(
      options,
      `/api/v3/movie?tmdbId=${intent.tmdbId}`,
      (_k, body) => ({
        state: "movie-registration" as const,
        result: readExactRadarrRegistration(intent.tmdbId, body),
      }),
      256 * 1024,
    )(input, permit);
    if (
      registration.state !== "movie-registration" ||
      registration.result?.state !== "not-observed" ||
      !(await permit.canContinue())
    )
      return null;
    const q = {
        source: intent.source,
        query: { mode: "tmdb" as const, id: intent.tmdbId },
      },
      path = privateRadarrLookupPath(q);
    if (!path) return null;
    const meta = await createVerifiedRead(
      { ...options, timeoutMs: privateRadarrLookupTimeoutMs },
      path,
      (_k, body) => ({
        state: "lookup-result" as const,
        result: projectPrivateRadarrLookup(q, body),
      }),
      maxPrivateRadarrLookupBytes,
    )(input, permit);
    if (
      meta.state !== "lookup-result" ||
      meta.result?.state !== "observed" ||
      meta.result.candidates.length !== 1 ||
      meta.result.conflicting !== 0 ||
      meta.result.truncated ||
      !(await permit.canContinue())
    )
      return null;
    const movie = meta.result.candidates[0];
    if (
      !movie ||
      movie.tmdbId !== intent.tmdbId ||
      movie.reportedNativeId !== null ||
      movie.excluded === true
    )
      return null;
    const readBytes = (path: ArrReadPath, limit: number) =>
      createVerifiedRead(
        options,
        path,
        (_k, body) => ({ state: "reference-bytes" as const, body }),
        limit,
      )(input, permit);
    const profiles = await readBytes("/api/v3/qualityprofile", 256 * 1024);
    if (profiles.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const folders = await readBytes("/api/v3/rootfolder", maxArrStatusBytes);
    if (folders.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const tags = await readBytes("/api/v3/tag", 128 * 1024);
    if (tags.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const refs = readRadarrPreparationReferences(
      profiles.body,
      folders.body,
      tags.body,
    );
    if (!refs) return null;
    const selectedProfile = refs.profiles.find(
        (r) => r.id === intent.profileId,
      ),
      selectedFolder = refs.folders.find((r) => r.id === intent.folderId),
      selectedTags = refs.tags.filter((r) => intent.tagIds.includes(r.id));
    if (
      !selectedProfile ||
      !selectedFolder ||
      selectedTags.length !== intent.tagIds.length
    )
      return null;
    try {
      const decode = (b: Uint8Array): unknown =>
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b));
      const profileRows = z
          .array(z.object({ id: z.int().positive() }).passthrough())
          .max(64)
          .safeParse(decode(profiles.body)),
        folderRows = z
          .array(
            z.object({
              id: z.int().positive(),
              path: z.string().min(1).max(256),
            }),
          )
          .max(64)
          .safeParse(decode(folders.body));
      if (!profileRows.success || !folderRows.success) return null;
      const profile = profileRows.data.filter((p) => p.id === intent.profileId),
        folder = folderRows.data.filter((f) => f.id === intent.folderId);
      if (
        profile.length !== 1 ||
        folder.length !== 1 ||
        !profile[0] ||
        !folder[0]
      )
        return null;
      const evidence: MovieAdditionEvidence = {
        source: intent.source,
        activationId: intent.activationId,
        writeEpoch: intent.writeEpoch,
        tmdbId: intent.tmdbId,
        title: movie.title,
        year: movie.year,
        profile: {
          id: selectedProfile.id,
          label: selectedProfile.label,
          nativeDigest: createHash("sha256")
            .update(JSON.stringify(sortedJson(profile[0])))
            .digest("hex"),
        },
        folder: { id: selectedFolder.id, path: folder[0].path },
        tags: selectedTags,
        observedRegistration: "not-observed",
        excluded: false,
      };
      return bindMovieAdditionEvidence(intent, evidence) &&
        (await permit.canContinue())
        ? evidence
        : null;
    } catch {
      return null;
    }
  };
}

export function createVerifiedSonarrSeriesAdditionEvidenceReader(
  options: Options,
) {
  return async (
    input: Input,
    permit: ReadAdmission,
    raw: unknown,
  ): Promise<SeriesAdditionEvidence | null> => {
    const parsed = seriesAdditionIntent.safeParse(raw);
    if (
      !permit ||
      !parsed.success ||
      input.kind !== "Sonarr" ||
      parsed.data.source !== input.instanceId ||
      parsed.data.selection.mode !== "unmonitored" ||
      parsed.data.selection.seasonSelection.kind !== "none" ||
      parsed.data.selection.includeSpecials ||
      parsed.data.selection.futureSeasons ||
      !(await permit.canContinue())
    )
      return null;
    const intent = parsed.data;
    const status = await createVerifiedArrStatus(options)(input, permit);
    if (
      status.state !== "reachable" ||
      status.version !== privateSonarrLookupVersion ||
      !(await permit.canContinue())
    )
      return null;
    const registration = await createVerifiedRead(
      options,
      `/api/v3/series?tvdbId=${intent.tvdbId}`,
      (_k, body) => ({
        state: "series-registration" as const,
        result: readExactSonarrRegistration(intent.tvdbId, body),
      }),
      256 * 1024,
    )(input, permit);
    if (
      registration.state !== "series-registration" ||
      registration.result?.state !== "not-observed" ||
      !(await permit.canContinue())
    )
      return null;
    const q = {
        source: intent.source,
        query: { mode: "tvdb" as const, id: intent.tvdbId },
      },
      path = privateSonarrLookupPath(q);
    if (!path) return null;
    const meta = await createVerifiedRead(
      { ...options, timeoutMs: privateSonarrLookupTimeoutMs },
      path,
      (_k, body) => ({
        state: "lookup-result" as const,
        result: projectPrivateSonarrLookup(q, body),
      }),
      maxPrivateSonarrLookupBytes,
    )(input, permit);
    if (
      meta.state !== "lookup-result" ||
      meta.result?.state !== "observed" ||
      meta.result.candidates.length !== 1 ||
      meta.result.conflicting !== 0 ||
      meta.result.truncated ||
      !(await permit.canContinue())
    )
      return null;
    const series = meta.result.candidates[0];
    if (
      !series ||
      series.tvdbId !== intent.tvdbId ||
      series.reportedNativeId !== null ||
      series.seasons === null
    )
      return null;
    const readBytes = (path: ArrReadPath, limit: number) =>
      createVerifiedRead(
        options,
        path,
        (_k, body) => ({ state: "reference-bytes" as const, body }),
        limit,
      )(input, permit);
    const profiles = await readBytes("/api/v3/qualityprofile", 256 * 1024);
    if (profiles.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const folders = await readBytes("/api/v3/rootfolder", maxArrStatusBytes);
    if (folders.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const tags = await readBytes("/api/v3/tag", 128 * 1024);
    if (tags.state !== "reference-bytes" || !(await permit.canContinue()))
      return null;
    const refs = readSonarrPreparationReferences(
      profiles.body,
      folders.body,
      tags.body,
    );
    if (!refs) return null;
    const selectedProfile = refs.profiles.find(
        (r) => r.id === intent.selection.profileId,
      ),
      selectedFolder = refs.folders.find(
        (r) => r.id === intent.selection.folderId,
      ),
      selectedTags = refs.tags.filter((r) =>
        intent.selection.tagIds.includes(r.id),
      );
    if (
      !selectedProfile ||
      !selectedFolder ||
      selectedTags.length !== intent.selection.tagIds.length
    )
      return null;
    try {
      const decode = (b: Uint8Array): unknown =>
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b));
      const profileRows = z
          .array(z.object({ id: z.int().positive() }).passthrough())
          .max(64)
          .safeParse(decode(profiles.body)),
        folderRows = z
          .array(
            z.object({
              id: z.int().positive(),
              path: z.string().min(1).max(256),
            }),
          )
          .max(64)
          .safeParse(decode(folders.body));
      if (!profileRows.success || !folderRows.success) return null;
      const profile = profileRows.data.filter(
          (p) => p.id === intent.selection.profileId,
        ),
        folder = folderRows.data.filter(
          (f) => f.id === intent.selection.folderId,
        );
      if (
        profile.length !== 1 ||
        folder.length !== 1 ||
        !profile[0] ||
        !folder[0]
      )
        return null;
      const evidence: SeriesAdditionEvidence = {
        source: intent.source,
        activationId: intent.activationId,
        writeEpoch: intent.writeEpoch,
        revision: intent.revision,
        tvdbId: intent.tvdbId,
        title: series.title,
        year: series.year,
        seasons: series.seasons,
        reportedSeriesType: series.seriesType,
        profile: {
          id: selectedProfile.id,
          label: selectedProfile.label,
          nativeDigest: createHash("sha256")
            .update(JSON.stringify(sortedJson(profile[0])))
            .digest("hex"),
        },
        folder: { id: selectedFolder.id, path: folder[0].path },
        tags: selectedTags,
        registration: "not-observed",
      };
      return bindSeriesAdditionEvidence(intent, evidence)?.qualification ===
        "unmonitored-only" && (await permit.canContinue())
        ? evidence
        : null;
    } catch {
      return null;
    }
  };
}

/** Positive-only series receipt reconciliation; no metadata lookup or write. */
export function createVerifiedSonarrSeriesRegistrationObservation(
  options: Options,
) {
  return async (input: Input, permission: ReadAdmission, raw: unknown) => {
    const tvdb =
      privateSonarrSeriesPreparationInput.shape.tvdbId.safeParse(raw);
    if (
      !tvdb.success ||
      !permission ||
      input.kind !== "Sonarr" ||
      permission.signal.aborted ||
      !(await permission.canContinue())
    )
      return null;
    const status = await createVerifiedArrStatus(options)(input, permission);
    if (
      status.state !== "reachable" ||
      status.version !== privateSonarrLookupVersion ||
      !(await permission.canContinue())
    )
      return null;
    const observation = await createVerifiedRead(
      options,
      `/api/v3/series?tvdbId=${tvdb.data}`,
      (_kind, body) => ({
        state: "series-registration" as const,
        result: readExactSonarrRegistration(tvdb.data, body),
      }),
      256 * 1024,
    )(input, permission);
    if (
      observation.state !== "series-registration" ||
      observation.result?.state !== "existing" ||
      permission.signal.aborted ||
      !(await permission.canContinue())
    )
      return null;
    return {
      tvdbId: tvdb.data,
      nativeSeriesId: observation.result.series.nativeId,
      observedAtMs: Date.now(),
    };
  };
}

/** Internal read-only evidence for exact existing episode monitoring.
 * Never call metadata lookup, search, or an endpoint for another series.
 * A double series read rejects an observed change of series configuration
 * while reading the bounded episode list. The caller still owns the live
 * grant/revision checks, explicit confirmation and durable command journal.
 */
export function createVerifiedSonarrEpisodeMonitoringEvidenceReader(
  options: Options,
) {
  return createVerifiedSonarrCompleteEvidenceReader(
    options,
    projectEpisodeMonitoringEvidence,
    (value) => value.series,
  );
}

/** Read-only mode review evidence including the original airing dates.
 * Reuses the same exact pinned request path and admission checks.
 */
export function createVerifiedSonarrEpisodeModeEvidenceReader(
  options: Options,
) {
  return createVerifiedSonarrCompleteEvidenceReader(
    options,
    projectSonarrEpisodeModeEvidence,
    (value) => value.snapshot.series,
  );
}

function createVerifiedSonarrCompleteEvidenceReader<T>(
  options: Options,
  project: (binding: unknown, series: unknown, episodes: unknown) => T | null,
  identify: (value: T) => { id: number; tvdbId: number },
) {
  return async (input: Input, permit: ReadAdmission, raw: unknown) => {
    const parsed = z
      .union([episodeMonitoringIntent, episodeMonitoringReadBinding])
      .safeParse(raw);
    if (
      !permit ||
      !parsed.success ||
      input.kind !== "Sonarr" ||
      parsed.data.source !== input.instanceId ||
      permit.signal.aborted
    )
      return null;
    const intent = parsed.data;
    const binding = {
      source: intent.source,
      activationId: intent.activationId,
      writeEpoch: intent.writeEpoch,
      revision: intent.revision,
    };
    try {
      if (!(await permit.canContinue())) return null;
      const status = await createVerifiedArrStatus(options)(input, permit);
      if (
        status.state !== "reachable" ||
        status.version !== privateSonarrLookupVersion ||
        !(await permit.canContinue())
      )
        return null;
      const readJson = (path: ArrReadPath, limit: number) =>
        createVerifiedRead(
          options,
          path,
          (_kind, body) => ({
            state: "episode-monitoring-evidence" as const,
            value: JSON.parse(
              new TextDecoder("utf-8", { fatal: true }).decode(body),
            ) as unknown,
          }),
          limit,
        )(input, permit);
      const seriesPath = `/api/v3/series/${intent.seriesId}` as const;
      const first = await readJson(seriesPath, maxArrStatusBytes);
      if (
        first.state !== "episode-monitoring-evidence" ||
        !(await permit.canContinue())
      )
        return null;
      const episodes = await readJson(
        `/api/v3/episode?seriesId=${intent.seriesId}`,
        maxPrivateSonarrEpisodeBytes,
      );
      if (
        episodes.state !== "episode-monitoring-evidence" ||
        !(await permit.canContinue())
      )
        return null;
      const last = await readJson(seriesPath, maxArrStatusBytes);
      if (
        last.state !== "episode-monitoring-evidence" ||
        permit.signal.aborted ||
        !(await permit.canContinue())
      )
        return null;
      const a = project(binding, first.value, episodes.value),
        b = project(binding, last.value, episodes.value);
      if (
        !a ||
        !b ||
        identify(a).id !== intent.seriesId ||
        identify(a).tvdbId !== intent.tvdbId ||
        JSON.stringify(a) !== JSON.stringify(b)
      )
        return null;
      return a;
    } catch {
      return null;
    }
  };
}

type PersistentRuleRead = {
  evidence: MovieMonitoringEvidence | EpisodeMonitoringEvidence | null;
  observation: MonitoringRuleObservation | null;
  qualityTarget: RuleCutoffTargetSummary | null;
};
const unavailableRuleRead: PersistentRuleRead = {
  evidence: null,
  observation: null,
  qualityTarget: null,
};

/** Internal, pinned, bounded read of the rule and any explicitly chosen
 * configured quality cutoff. The entire media snapshot and selected profile
 * are read again after the exact file resources. No profile write, search,
 * file path, or inferred quality from resolution. The caller supplies the
 * same live authority/fence capability for every GET. */
export function createVerifiedPersistentMonitoringRuleReader(options: Options) {
  return async (
    input: Input,
    permit: ReadAdmission,
    raw: unknown,
    fence: unknown,
  ): Promise<PersistentRuleRead> => {
    const d = monitoringRuleDraft.safeParse(raw);
    if (
      !d.success ||
      !permit ||
      permit.signal.aborted ||
      d.data.source !== input.instanceId ||
      (input.kind === "Radarr") !== (d.data.target.kind === "radarr-movie")
    )
      return unavailableRuleRead;
    const draft = d.data,
      target = draft.target,
      policy = draft.finalPolicy;
    const cutoff =
      policy.kind === "condition" && policy.condition.kind.endsWith("-cutoff");
    const binding = {
      source: draft.source,
      activationId: draft.activationId,
      writeEpoch: draft.writeEpoch,
      revision: draft.revision,
    };
    try {
      if (!cutoff) {
        if (target.kind === "radarr-movie") {
          const evidence =
            await createVerifiedRadarrMovieMonitoringEvidenceReader(options)(
              input,
              permit,
              {
                source: draft.source,
                nativeMovieId: target.nativeMovieId,
                tmdbId: target.tmdbId,
              },
            );
          return {
            evidence,
            observation: projectMovieRuleObservation(
              draft,
              binding,
              evidence,
              fence,
            ),
            qualityTarget: null,
          };
        }
        const evidence =
          await createVerifiedSonarrEpisodeMonitoringEvidenceReader(options)(
            input,
            permit,
            { ...binding, seriesId: target.seriesId, tvdbId: target.tvdbId },
          );
        return {
          evidence,
          observation: projectSeriesRuleObservation(draft, evidence, fence),
          qualityTarget: null,
        };
      }
      const readProfile = async (profileId: number) => {
        const value = await createVerifiedPrivateQualityProfileReader(options)(
          input,
          permit,
          { source: draft.source, profileId },
        );
        return bindRuleCutoffProfile(
          value,
          input.kind === "Radarr" ? "radarr" : "sonarr",
          profileId,
        );
      };
      const readFile = async (
        media: IsolatedReleaseTarget,
        pointer: CurrentFilePointer,
      ) => {
        if (pointer.state !== "present") return null;
        const path: ArrReadPath =
          media.kind === "film"
            ? `/api/v3/moviefile/${pointer.fileId}`
            : `/api/v3/episodefile/${pointer.fileId}`;
        const result = await createVerifiedRead(
          options,
          path,
          (_kind, body) => ({
            state: "rule-cutoff-file" as const,
            file: projectCurrentFile(
              media,
              pointer.fileId,
              JSON.parse(
                new TextDecoder("utf-8", { fatal: true }).decode(body),
              ),
            ),
          }),
          maxVerifiedArrReadBytes,
        )(input, permit);
        return result.state === "rule-cutoff-file" ? result.file : null;
      };
      if (target.kind === "radarr-movie") {
        const pinned = await createVerifiedArrStatus(options)(input, permit);
        if (
          pinned.state !== "reachable" ||
          pinned.version !== movieMonitoringNativeVersion ||
          !(await permit.canContinue())
        )
          return unavailableRuleRead;
        const media: IsolatedReleaseTarget = {
          kind: "film",
          movieId: target.nativeMovieId,
          tmdbId: target.tmdbId,
        };
        const readMedia = async () => {
          const result = await createVerifiedRead(
            options,
            `/api/v3/movie?tmdbId=${target.tmdbId}`,
            (_kind, body) => {
              const evidence = readExactRadarrMovieMonitoring(
                {
                  source: draft.source,
                  nativeMovieId: target.nativeMovieId,
                  tmdbId: target.tmdbId,
                },
                body,
              );
              const rows = JSON.parse(
                new TextDecoder("utf-8", { fatal: true }).decode(body),
              ) as unknown;
              return {
                state: "rule-cutoff-media" as const,
                value:
                  evidence && Array.isArray(rows) && rows.length === 1
                    ? {
                        evidence,
                        pointer: resolveCurrentFilePointer(media, rows[0]),
                      }
                    : null,
              };
            },
            256 * 1024,
          )(input, permit);
          return result.state === "rule-cutoff-media" ? result.value : null;
        };
        const before = await readMedia();
        if (!before) return unavailableRuleRead;
        const first = await readProfile(before.evidence.profileId);
        if (!first) return unavailableRuleRead;
        const file = await readFile(media, before.pointer);
        const last = await readProfile(before.evidence.profileId);
        const after = await readMedia();
        if (
          !last ||
          !after ||
          first.profileRevision !== last.profileRevision ||
          JSON.stringify(before) !== JSON.stringify(after) ||
          permit.signal.aborted ||
          !(await permit.canContinue())
        )
          return unavailableRuleRead;
        const quality = {
          source: draft.source,
          nativeMovieId: target.nativeMovieId,
          tmdbId: target.tmdbId,
          profileId: after.evidence.profileId,
          configurationDigest: after.evidence.configurationDigest,
          profileRevision: last.profileRevision,
          hasFile: after.evidence.hasFile,
          cutoff: classifyRuleCutoff(last, after.pointer, file),
        };
        const observation = projectMovieRuleObservation(
          draft,
          binding,
          after.evidence,
          fence,
          quality,
        );
        return {
          evidence: after.evidence,
          observation,
          qualityTarget:
            last.resolved &&
            observation &&
            observation.condition !== "not-applicable"
              ? {
                  profileId: last.profile.id,
                  cutoffId: last.profile.cutoffId,
                  cutoffResolved: true,
                  basis: "configured-quality-order",
                  state: observation.condition,
                  customFormatsEvaluated: false,
                  diskEvidence: "not-checked",
                }
              : null,
        };
      }
      if (
        policy.kind !== "condition" ||
        policy.condition.kind !== "episode-profile-cutoff"
      )
        return unavailableRuleRead;
      const readSeries = () =>
        createVerifiedSonarrEpisodeMonitoringEvidenceReader(options)(
          input,
          permit,
          { ...binding, seriesId: target.seriesId, tvdbId: target.tvdbId },
        );
      const before = await readSeries();
      if (!before) return unavailableRuleRead;
      const first = await readProfile(before.series.qualityProfileId);
      if (!first) return unavailableRuleRead;
      const picked = policy.condition.positions.map((p) =>
        before.episodes.find(
          (e) =>
            e.seasonNumber === p.seasonNumber &&
            e.episodeNumber === p.episodeNumber,
        ),
      );
      if (picked.some((p) => !p)) return unavailableRuleRead;
      const episodes: {
        seasonNumber: number;
        episodeNumber: number;
        id: number;
        episodeFileId: number | null;
        cutoff: RuleCutoffState;
      }[] = [];
      for (const row of picked) {
        if (!row || permit.signal.aborted || !(await permit.canContinue()))
          return unavailableRuleRead;
        const media: IsolatedReleaseTarget = {
          kind: "episode",
          seriesId: target.seriesId,
          episodeId: row.id,
          seasonNumber: row.seasonNumber,
          episodeNumber: row.episodeNumber,
        };
        const pointer: CurrentFilePointer =
          row.episodeFileId === null
            ? { state: "none" }
            : before.episodes.filter(
                  (e) => e.episodeFileId === row.episodeFileId,
                ).length === 1
              ? { state: "present", fileId: row.episodeFileId }
              : { state: "shared" };
        const file = await readFile(media, pointer);
        episodes.push({
          seasonNumber: row.seasonNumber,
          episodeNumber: row.episodeNumber,
          id: row.id,
          episodeFileId: row.episodeFileId,
          cutoff: classifyRuleCutoff(first, pointer, file),
        });
      }
      const last = await readProfile(before.series.qualityProfileId);
      const after = await readSeries();
      if (
        !last ||
        !after ||
        last.profileRevision !== first.profileRevision ||
        JSON.stringify(before) !== JSON.stringify(after) ||
        permit.signal.aborted ||
        !(await permit.canContinue())
      )
        return unavailableRuleRead;
      const observation = projectSeriesRuleObservation(draft, after, fence, {
        source: draft.source,
        seriesId: target.seriesId,
        tvdbId: target.tvdbId,
        profileId: after.series.qualityProfileId,
        profileRevision: last.profileRevision,
        revision: draft.revision,
        episodes,
      });
      return {
        evidence: after,
        observation,
        qualityTarget:
          last.resolved &&
          observation &&
          observation.condition !== "not-applicable"
            ? {
                profileId: last.profile.id,
                cutoffId: last.profile.cutoffId,
                cutoffResolved: true,
                basis: "configured-quality-order",
                state: observation.condition,
                customFormatsEvaluated: false,
                diskEvidence: "not-checked",
              }
            : null,
      };
    } catch {
      return unavailableRuleRead;
    }
  };
}
