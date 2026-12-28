import {
  privateMovieReleaseDates,
  projectPrivateMovieReleaseDates,
} from "./private-movie-release-dates.js";
import { z } from "zod";
import {
  privateTransferLinks,
  validPrivateTransferLinks,
} from "./private-arr-transfer-links.js";
import {
  privateQueueInput,
  privateQueueOutput,
  matchesPrivateQueuePage,
} from "./private-arr-queue.js";
import {
  privateHistoryInput,
  privateHistoryOutput,
  matchesPrivateHistoryPage,
} from "./private-arr-history.js";

export const privateMediaNativeId = z.int().positive().max(2_147_483_647);
const mediaKind = z.enum(["sonarr", "radarr"]);
export const privateMediaEvidenceInput = z.strictObject({
  source: privateQueueInput.shape.source,
  kind: mediaKind,
  nativeId: privateMediaNativeId,
  queuePage: privateQueueInput.shape.page,
  historyPage: privateHistoryInput.shape.page,
  queueFilters: privateQueueInput.shape.filters,
  historyFilters: privateHistoryInput.shape.filters,
});

const media = z.strictObject({
  kind: mediaKind,
  nativeId: privateMediaNativeId,
  title: z.string().min(1).max(300),
  fileState: z.enum(["reported", "none", "unknown"]),
  episodeFileCount: z.int().min(0).max(2_147_483_647).nullable(),
  observedAt: z.iso.datetime(),
  diagnosticFacts: z
    .strictObject({
      monitored: z.boolean().nullable(),
      qualityProfileId: privateMediaNativeId.nullable(),
      releaseDates: privateMovieReleaseDates.optional(),
    })
    .optional(),
});
export type PrivateMediaEvidence = z.infer<typeof media>;

export const privateMediaEvidenceOutput = z
  .strictObject({
    state: z.enum(["observed", "partial"]),
    source: privateQueueInput.shape.source,
    media,
    queue: privateQueueOutput,
    history: privateHistoryOutput,
    identity: z.literal("same-source-media-only"),
    transferCorrelation: z.enum(["not-established", "native-page-links"]),
    nativeTransferLinks: privateTransferLinks.optional(),
    diskEvidence: z.literal("not-checked"),
  })
  .refine(
    ({
      state,
      media,
      queue,
      history,
      transferCorrelation,
      nativeTransferLinks,
    }) =>
      (nativeTransferLinks === undefined
        ? transferCorrelation === "not-established"
        : validPrivateTransferLinks(nativeTransferLinks, queue, history) &&
          transferCorrelation ===
            (nativeTransferLinks.links.length > 0
              ? "native-page-links"
              : "not-established")) &&
      state ===
        (queue.state === "observed" && history.state === "observed"
          ? "observed"
          : "partial") &&
      (queue.state !== "observed" ||
        (queue.kind === media.kind && queue.comparison === undefined)) &&
      (history.state !== "observed" ||
        (history.kind === media.kind &&
          history.rows.every(({ media: row }) =>
            media.kind === "radarr"
              ? row.kind === "movie" && row.movieId === media.nativeId
              : row.kind === "episode" && row.seriesId === media.nativeId,
          ))),
  );

const nativeMedia = z.object({
  id: privateMediaNativeId,
  title: z.string().min(1).max(300),
  hasFile: z.boolean().optional().catch(undefined),
  monitored: z.boolean().optional().catch(undefined),
  qualityProfileId: privateMediaNativeId.optional().catch(undefined),
  inCinemas: z.unknown().optional(),
  digitalRelease: z.unknown().optional(),
  physicalRelease: z.unknown().optional(),
  statistics: z
    .object({ episodeFileCount: z.int().min(0).max(2_147_483_647) })
    .optional()
    .catch(undefined),
});

/** A source's current declaration, not a physical file check. */
export function projectPrivateMediaEvidence(
  kind: "Sonarr" | "Radarr",
  nativeId: number,
  raw: unknown,
  now = new Date(),
): PrivateMediaEvidence | null {
  const result = nativeMedia.safeParse(raw);
  if (!result.success || result.data.id !== nativeId) return null;
  const { title, hasFile, statistics, monitored, qualityProfileId } =
    result.data;
  const releaseDates =
    kind === "Radarr"
      ? projectPrivateMovieReleaseDates(
          result.data.inCinemas,
          result.data.digitalRelease,
          result.data.physicalRelease,
        )
      : undefined;
  const diagnosticFacts =
    monitored !== undefined ||
    qualityProfileId !== undefined ||
    releaseDates !== undefined
      ? {
          monitored: monitored ?? null,
          qualityProfileId: qualityProfileId ?? null,
          ...(releaseDates ? { releaseDates } : {}),
        }
      : undefined;
  const episodeFileCount =
    kind === "Sonarr" ? (statistics?.episodeFileCount ?? null) : null;
  return {
    kind: kind === "Sonarr" ? "sonarr" : "radarr",
    nativeId,
    title,
    fileState:
      kind === "Radarr"
        ? hasFile === true
          ? "reported"
          : hasFile === false
            ? "none"
            : "unknown"
        : episodeFileCount === null
          ? "unknown"
          : episodeFileCount > 0
            ? "reported"
            : "none",
    episodeFileCount,
    observedAt: now.toISOString(),
    ...(diagnosticFacts ? { diagnosticFacts } : {}),
  };
}

export function matchesPrivateMediaEvidence(
  value: z.infer<typeof privateMediaEvidenceOutput>,
  input: z.infer<typeof privateMediaEvidenceInput>,
) {
  return (
    value.source === input.source &&
    value.media.kind === input.kind &&
    value.media.nativeId === input.nativeId &&
    matchesPrivateQueuePage(value.queue, input.queuePage, input.queueFilters) &&
    matchesPrivateHistoryPage(
      value.history,
      input.historyPage,
      input.historyFilters,
    )
  );
}
