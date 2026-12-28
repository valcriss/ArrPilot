import { privateObservationEvidence } from "./private-observation-contract.js";
import {
  qualityTargetFacts,
  qualityDiagnosticSummary,
  projectQualityDiagnosticRules,
  type QualityTargetFacts,
} from "./private-quality-diagnostic-rules.js";
import { projectPrivateMovieReleaseDates } from "./private-movie-release-dates.js";
import { z } from "zod";
import {
  isolatedReleaseLookup,
  isolatedReleaseTarget,
  type IsolatedReleaseLookup,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";
import {
  privateCurrentFile,
  resolveCurrentFilePointer,
  type CurrentFilePointer,
  type PrivateCurrentFile,
} from "./private-arr-current-file.js";
// Target identity is projected below without invoking interactive release reads.

const positive = z.int().positive().max(2_147_483_647);
const qualityId = z.int().min(0).max(2_147_483_647);
const score = z.int().min(-2_147_483_648).max(2_147_483_647);
const safeLabel = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine(
    (value) =>
      !Array.from(value).some((ch) => {
        const code = ch.charCodeAt(0);
        return code < 32 || code === 127 || "<>\\".includes(ch);
      }) &&
      !/^(?:\/|[A-Za-z]:|[a-z][a-z0-9+.-]*:\/\/)/iu.test(value) &&
      !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(value),
  );
export const privateQualityProfileInput = z
  .strictObject({
    source: z
      .string()
      .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
    profileId: positive.optional(),
    target: isolatedReleaseLookup.optional(),
  })
  .refine(
    (value) => value.profileId === undefined || value.target === undefined,
  );
export type PrivateQualityProfileInput = z.infer<
  typeof privateQualityProfileInput
>;
export const privateQualityProfileMcpInput = privateQualityProfileInput
  .safeExtend({ reuseObservation: z.literal(true).optional() })
  .refine(
    (value) =>
      value.reuseObservation === undefined || value.target === undefined,
  );
export type PrivateQualityProfileMcpInput = z.infer<
  typeof privateQualityProfileMcpInput
>;

const summary = z.strictObject({
  id: positive,
  name: safeLabel,
  upgradeAllowed: z.boolean(),
  cutoffId: qualityId,
});
const quality = z.strictObject({
  id: qualityId,
  name: safeLabel,
  allowed: z.boolean(),
});
const rank = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("quality"), quality }),
  z.strictObject({
    kind: z.literal("group"),
    id: positive,
    name: safeLabel,
    allowed: z.boolean(),
    qualities: z.array(quality).min(1).max(80),
  }),
]);
const format = z.strictObject({ id: positive, name: safeLabel, score });
const cutoff = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("quality"),
    id: qualityId,
    name: safeLabel,
    allowed: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("group"),
    id: positive,
    name: safeLabel,
    allowed: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("unknown"), id: qualityId }),
]);
const selectedProfile = summary.extend({
  cutoff,
  orderedItems: z.array(rank).max(80),
  formatScores: z.array(format).max(128).nullable(),
  minFormatScore: score.nullable(),
  cutoffFormatScore: score.nullable(),
  minUpgradeFormatScore: score.nullable(),
});
type SelectedProfile = z.infer<typeof selectedProfile>;
const fileObservation = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("observed"), file: privateCurrentFile }),
  z.strictObject({ state: z.literal("none") }),
  z.strictObject({ state: z.literal("shared") }),
  z.strictObject({ state: z.literal("ambiguous") }),
  z.strictObject({ state: z.literal("unavailable") }),
]);
type FileObservation = z.infer<typeof fileObservation>;
const comparison = z.enum(["met", "below", "unknown"]);
const axes = z.strictObject({
  qualityAllowed: z.enum(["allowed", "not-allowed", "unknown"]),
  configuredQualityCutoff: comparison,
  effectiveQualityCutoff: comparison,
  minimumFormatScore: comparison,
  configuredFormatTarget: comparison,
  effectiveFormatTarget: comparison,
});
type Axes = z.infer<typeof axes>;
const assessment = z.strictObject({
  source: privateQualityProfileInput.shape.source,
  target: isolatedReleaseTarget,
  profileId: positive,
  monitored: z.boolean(),
  file: fileObservation,
  axes,
  diskEvidence: z.literal("not-checked"),
  actionability: z.literal("not-established"),
  targetFacts: qualityTargetFacts.optional(),
});
type QualityAssessment = z.infer<typeof assessment>;

function meets(
  observed: number | null,
  threshold: number | null,
): z.infer<typeof comparison> {
  return observed === null || threshold === null
    ? "unknown"
    : observed >= threshold
      ? "met"
      : "below";
}

/** Native order (group position, not resolution, child ordering or revision).
 * Both pinned vendor QualityModelComparer/UpgradeDiskSpecification compare groups
 * without child order; with upgrades off the effective floor is the first
 * allowed quality and minimum format score. Keep configured targets distinct.
 * No claim about a candidate, filesystem, search or actual upgrade eligibility. */
export function compareDeclaredQuality(
  profile: SelectedProfile | null,
  file: PrivateCurrentFile | null,
): Axes {
  const unknown: Axes = {
    qualityAllowed: "unknown",
    configuredQualityCutoff: "unknown",
    effectiveQualityCutoff: "unknown",
    minimumFormatScore: "unknown",
    configuredFormatTarget: "unknown",
    effectiveFormatTarget: "unknown",
  };
  if (!profile || !file) return unknown;
  const ranks = profile.orderedItems.map((entry) =>
    entry.kind === "group"
      ? {
          id: entry.id,
          allowed: entry.allowed,
          qualities: entry.qualities.map((q) => q.id),
        }
      : {
          id: entry.quality.id,
          allowed: entry.quality.allowed,
          qualities: [entry.quality.id],
        },
  );
  const position =
    file.qualityId === null
      ? -1
      : ranks.findIndex((r) => r.qualities.includes(file.qualityId!));
  const configured =
    profile.cutoff.kind === "unknown" || !profile.cutoff.allowed
      ? -1
      : ranks.findIndex((r) => r.id === profile.cutoffId);
  const effective = profile.upgradeAllowed
    ? configured
    : ranks.findIndex((r) => r.allowed);
  // An unrecognized or disallowed quality is reported independently from the rank.
  const allowed = ranks[position]?.allowed;
  const rank = position < 0 ? null : position;
  return {
    qualityAllowed:
      allowed === undefined ? "unknown" : allowed ? "allowed" : "not-allowed",
    configuredQualityCutoff: meets(rank, configured < 0 ? null : configured),
    effectiveQualityCutoff: meets(rank, effective < 0 ? null : effective),
    minimumFormatScore: meets(file.customFormatScore, profile.minFormatScore),
    configuredFormatTarget: meets(
      file.customFormatScore,
      profile.cutoffFormatScore,
    ),
    effectiveFormatTarget: meets(
      file.customFormatScore,
      profile.upgradeAllowed
        ? profile.cutoffFormatScore
        : profile.minFormatScore,
    ),
  };
}

export type PrivateQualityAssignment = {
  target: IsolatedReleaseTarget;
  profileId: number;
  monitored: boolean;
  pointer: CurrentFilePointer;
  targetFacts?: QualityTargetFacts;
};

const nativeAssignment = z.object({
  id: positive,
  qualityProfileId: positive,
  monitored: z.boolean(),
});
const nativeFilm = nativeAssignment.extend({
  tmdbId: positive,
  inCinemas: z.unknown().optional(),
  digitalRelease: z.unknown().optional(),
  physicalRelease: z.unknown().optional(),
});
const nativeEpisodes = z
  .array(
    z.object({
      id: positive,
      seriesId: positive,
      seasonNumber: qualityId,
      episodeNumber: qualityId,
      monitored: z.boolean(),
      airDateUtc: z.iso.datetime({ offset: true }).nullable().catch(null),
      airDate: z.iso.date().nullable().catch(null),
    }),
  )
  .max(1500);

/** Separate the native assignment from the user's lookup. Require an exact
 * identity, no duplicate episodes/positions, and effective series+episode monitoring. */
export function projectPrivateQualityAssignment(
  kind: "Sonarr" | "Radarr",
  lookup: IsolatedReleaseLookup,
  media: unknown,
  episodes: unknown = null,
): PrivateQualityAssignment | null {
  if (kind === "Radarr" && lookup.kind === "film") {
    const m = nativeFilm.safeParse(media);
    if (
      !m.success ||
      m.data.id !== lookup.movieId ||
      (lookup.tmdbId !== undefined && lookup.tmdbId !== m.data.tmdbId)
    )
      return null;
    const target = {
      kind: "film" as const,
      movieId: m.data.id,
      tmdbId: m.data.tmdbId,
    };
    const releaseDates = projectPrivateMovieReleaseDates(
      m.data.inCinemas,
      m.data.digitalRelease,
      m.data.physicalRelease,
    );
    return {
      target,
      profileId: m.data.qualityProfileId,
      monitored: m.data.monitored,
      pointer: resolveCurrentFilePointer(target, media),
      ...(releaseDates
        ? { targetFacts: { kind: "film" as const, releaseDates } }
        : {}),
    };
  }
  if (kind !== "Sonarr" || lookup.kind !== "episode") return null;
  const m = nativeAssignment.safeParse(media),
    e = nativeEpisodes.safeParse(episodes);
  if (!m.success || m.data.id !== lookup.seriesId || !e.success) return null;
  const ids = new Set<number>(),
    positions = new Set<string>();
  let found: (typeof e.data)[number] | undefined;
  for (const ep of e.data) {
    const pos = ep.seasonNumber + ":" + ep.episodeNumber;
    if (ep.seriesId !== lookup.seriesId || ids.has(ep.id) || positions.has(pos))
      return null;
    ids.add(ep.id);
    positions.add(pos);
    if (
      ep.seasonNumber === lookup.seasonNumber &&
      ep.episodeNumber === lookup.episodeNumber
    ) {
      if (lookup.episodeId !== undefined && lookup.episodeId !== ep.id)
        return null;
      found = ep;
    }
  }
  if (!found) return null;
  const target = {
    kind: "episode" as const,
    episodeId: found.id,
    seriesId: found.seriesId,
    seasonNumber: found.seasonNumber,
    episodeNumber: found.episodeNumber,
  };
  return {
    target,
    profileId: m.data.qualityProfileId,
    monitored: m.data.monitored && found.monitored,
    pointer: resolveCurrentFilePointer(target, episodes),
    targetFacts: {
      kind: "episode",
      seriesMonitored: m.data.monitored,
      episodeMonitored: found.monitored,
      airDateUtc:
        found.airDateUtc === null
          ? null
          : new Date(found.airDateUtc).toISOString(),
      airDate: found.airDate,
    },
  };
}
export function attachPrivateQualityAssessment(
  source: string,
  value: PrivateQualityProfileOutput,
  assignment: PrivateQualityAssignment,
  file: FileObservation,
): PrivateQualityProfileOutput {
  if (value.state !== "observed") return value;
  const pointer = assignment.pointer;
  if (
    pointer.state === "present"
      ? file.state === "observed"
        ? file.file.fileId !== pointer.fileId
        : !["ambiguous", "unavailable"].includes(file.state)
      : pointer.state !== file.state
  )
    return { state: "unavailable" };
  const detail =
    value.selected.state === "observed" ? value.selected.profile : null;
  const observed: QualityAssessment = {
    source,
    target: assignment.target,
    profileId: assignment.profileId,
    monitored: assignment.monitored,
    file,
    axes: compareDeclaredQuality(
      detail,
      file.state === "observed" ? file.file : null,
    ),
    diskEvidence: "not-checked",
    actionability: "not-established",
    ...(assignment.targetFacts ? { targetFacts: assignment.targetFacts } : {}),
  };
  const result = privateQualityProfileOutput.safeParse({
    ...value,
    compliance: "declared-file-axes",
    assessment: observed,
    diagnosis: projectQualityDiagnosticRules(
      observed,
      value.selected,
      value.observedAt,
    ),
  });
  return result.success ? result.data : { state: "unavailable" };
}

const selected = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-requested") }),
  z.strictObject({ state: z.literal("not-observed"), profileId: positive }),
  z.strictObject({
    state: z.literal("detail-unavailable"),
    profileId: positive,
  }),
  z.strictObject({ state: z.literal("observed"), profile: selectedProfile }),
]);
export const privateQualityProfileOutput = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable") }),
    z.strictObject({
      state: z.literal("observed"),
      kind: z.enum(["sonarr", "radarr"]),
      observedAt: z.iso.datetime(),
      profiles: z.array(summary).max(64),
      selected,
      provenance: z.literal("source-native-profile-order"),
      compliance: z.enum(["not-evaluated", "declared-file-axes"]),
      observation: privateObservationEvidence.optional(),
      assessment: assessment.optional(),
      diagnosis: qualityDiagnosticSummary.optional(),
    }),
  ])
  .refine((value) => {
    if (value.state === "unavailable") return true;
    if (new Set(value.profiles.map((p) => p.id)).size !== value.profiles.length)
      return false;
    const selection = value.selected;
    const review = value.assessment;
    if (
      value.observation &&
      (review !== undefined ||
        value.compliance !== "not-evaluated" ||
        value.observation.observedAt !== value.observedAt)
    )
      return false;
    if (
      value.diagnosis !== undefined &&
      (!review ||
        JSON.stringify(value.diagnosis) !==
          JSON.stringify(
            projectQualityDiagnosticRules(review, selection, value.observedAt),
          ))
    )
      return false;
    if ((value.compliance === "declared-file-axes") !== (review !== undefined))
      return false;
    if (review) {
      if (
        review.targetFacts &&
        (review.targetFacts.kind !== review.target.kind ||
          (review.targetFacts.kind === "episode" &&
            review.monitored !==
              (review.targetFacts.seriesMonitored &&
                review.targetFacts.episodeMonitored)))
      )
        return false;
      if (
        (review.target.kind === "film") !== (value.kind === "radarr") ||
        selection.state === "not-requested" ||
        (selection.state === "observed"
          ? selection.profile.id
          : selection.profileId) !== review.profileId ||
        JSON.stringify(review.axes) !==
          JSON.stringify(
            compareDeclaredQuality(
              selection.state === "observed" ? selection.profile : null,
              review.file.state === "observed" ? review.file.file : null,
            ),
          )
      )
        return false;
    }
    if (selection.state === "not-requested") return true;
    if (selection.state === "not-observed")
      return !value.profiles.some((p) => p.id === selection.profileId);
    if (selection.state === "detail-unavailable")
      return value.profiles.some((p) => p.id === selection.profileId);
    const p = selection.profile;
    const listed = value.profiles.find((row) => row.id === p.id);
    if (
      !listed ||
      listed.name !== p.name ||
      listed.cutoffId !== p.cutoffId ||
      listed.upgradeAllowed !== p.upgradeAllowed
    )
      return false;
    return (
      validItems(p.orderedItems) &&
      JSON.stringify(resolveCutoff(p.cutoffId, p.orderedItems)) ===
        JSON.stringify(p.cutoff) &&
      (p.formatScores === null ||
        new Set(p.formatScores.map((f) => f.id)).size === p.formatScores.length)
    );
  });
export type PrivateQualityProfileOutput = z.infer<
  typeof privateQualityProfileOutput
>;

const nativeSummary = z.object({
  id: positive,
  name: safeLabel,
  upgradeAllowed: z.boolean(),
  cutoff: qualityId,
});
const nativeQuality = z.object({ id: qualityId, name: safeLabel });
const nativeItem = z.object({
  id: qualityId.optional(),
  name: z.unknown().optional(),
  quality: nativeQuality.nullable().optional(),
  allowed: z.boolean(),
  items: z.array(z.unknown()).max(80),
});
const nativeFormat = z.object({ format: positive, name: safeLabel, score });
function qualityLeaf(raw: unknown) {
  const item = nativeItem.safeParse(raw);
  if (!item.success || !item.data.quality || item.data.items.length !== 0)
    return null;
  return { ...item.data.quality, allowed: item.data.allowed };
}
function validItems(items: z.infer<typeof rank>[]) {
  const ids = new Set<number>(),
    groups = new Set<number>();
  for (const item of items) {
    if (item.kind === "group") {
      if (groups.has(item.id) || ids.has(item.id)) return false;
      groups.add(item.id);
    }
    for (const q of item.kind === "group" ? item.qualities : [item.quality]) {
      if (ids.has(q.id) || groups.has(q.id)) return false;
      ids.add(q.id);
    }
  }
  return true;
}
function resolveCutoff(
  id: number,
  items: z.infer<typeof rank>[],
): z.infer<typeof cutoff> {
  const matching = items.filter((item) =>
    item.kind === "group" ? item.id === id : item.quality.id === id,
  );
  if (matching.length !== 1) return { kind: "unknown", id };
  const entry = matching[0]!;
  return entry.kind === "group"
    ? { kind: "group", id, name: entry.name, allowed: entry.allowed }
    : {
        kind: "quality",
        id,
        name: entry.quality.name,
        allowed: entry.quality.allowed,
      };
}
function projectDetail(
  raw: unknown,
  base: z.infer<typeof summary>,
): SelectedProfile | null {
  const detail = z
    .object({
      items: z.array(z.unknown()).max(80),
      formatItems: z.unknown().optional(),
      minFormatScore: score.nullable().catch(null),
      cutoffFormatScore: score.nullable().catch(null),
      minUpgradeFormatScore: score.nullable().catch(null),
    })
    .safeParse(raw);
  if (!detail.success) return null;
  const ordered: z.infer<typeof rank>[] = [];
  for (const rawItem of detail.data.items) {
    const item = nativeItem.safeParse(rawItem);
    if (!item.success) return null;
    const i = item.data;
    if (i.items.length === 0) {
      const leaf = qualityLeaf(rawItem);
      if (!leaf) return null;
      ordered.push({ kind: "quality", quality: leaf });
    } else {
      const name = safeLabel.safeParse(i.name);
      if (!i.id || !name.success || i.quality) return null;
      const qualities = i.items.map(qualityLeaf);
      if (qualities.some((q) => q === null)) return null;
      ordered.push({
        kind: "group",
        id: i.id,
        name: name.data,
        allowed: i.allowed,
        qualities: qualities.filter((q) => q !== null),
      });
    }
  }
  if (!validItems(ordered)) return null;
  const formats = z
    .array(nativeFormat)
    .max(128)
    .safeParse(detail.data.formatItems);
  const points =
    formats.success &&
    new Set(formats.data.map((f) => f.format)).size === formats.data.length
      ? formats.data.map((f) => ({
          id: f.format,
          name: f.name,
          score: f.score,
        }))
      : null;
  return {
    ...base,
    cutoff: resolveCutoff(base.cutoffId, ordered),
    orderedItems: ordered,
    formatScores: points,
    minFormatScore: detail.data.minFormatScore,
    cutoffFormatScore: detail.data.cutoffFormatScore,
    minUpgradeFormatScore: detail.data.minUpgradeFormatScore,
  };
}
export function matchesPrivateQualityProfile(
  value: PrivateQualityProfileOutput,
  request: PrivateQualityProfileMcpInput,
) {
  if (value.state === "unavailable") return true;
  if ((request.reuseObservation === true) !== (value.observation !== undefined))
    return false;
  const s = value.selected;
  if (request.target !== undefined) {
    const a = value.assessment,
      t = request.target;
    if (
      !a ||
      a.source !== request.source ||
      value.compliance !== "declared-file-axes"
    )
      return false;
    return t.kind === "film"
      ? a.target.kind === "film" &&
          a.target.movieId === t.movieId &&
          (t.tmdbId === undefined || a.target.tmdbId === t.tmdbId)
      : a.target.kind === "episode" &&
          a.target.seriesId === t.seriesId &&
          a.target.seasonNumber === t.seasonNumber &&
          a.target.episodeNumber === t.episodeNumber &&
          (t.episodeId === undefined || a.target.episodeId === t.episodeId);
  }
  if (value.assessment !== undefined || value.compliance !== "not-evaluated")
    return false;
  return request.profileId === undefined
    ? s.state === "not-requested"
    : s.state === "observed"
      ? s.profile.id === request.profileId
      : s.state !== "not-requested" && s.profileId === request.profileId;
}
/** Native profile order is descriptive only; no quality ranking or compliance is inferred. */
export function projectPrivateQualityProfiles(
  kind: "Sonarr" | "Radarr",
  request: PrivateQualityProfileInput,
  raw: unknown,
  now = new Date(),
): PrivateQualityProfileOutput {
  const unavailable = { state: "unavailable" } as const;
  if (
    !privateQualityProfileInput.safeParse(request).success ||
    request.target !== undefined ||
    !Array.isArray(raw) ||
    raw.length > 64
  )
    return unavailable;
  const profiles: z.infer<typeof summary>[] = [];
  let picked: z.infer<typeof selected> = { state: "not-requested" };
  for (const value of raw) {
    const n = nativeSummary.safeParse(value);
    if (!n.success || profiles.some((p) => p.id === n.data.id))
      return unavailable;
    const base = {
      id: n.data.id,
      name: n.data.name,
      upgradeAllowed: n.data.upgradeAllowed,
      cutoffId: n.data.cutoff,
    };
    profiles.push(base);
    if (base.id === request.profileId) {
      const detail = projectDetail(value, base);
      picked = detail
        ? { state: "observed", profile: detail }
        : { state: "detail-unavailable", profileId: base.id };
    }
  }
  if (request.profileId !== undefined && picked.state === "not-requested")
    picked = { state: "not-observed", profileId: request.profileId };
  const output = privateQualityProfileOutput.safeParse({
    state: "observed",
    kind: kind === "Sonarr" ? "sonarr" : "radarr",
    observedAt: now.toISOString(),
    profiles,
    selected: picked,
    provenance: "source-native-profile-order",
    compliance: "not-evaluated",
  });
  return output.success ? output.data : unavailable;
}
