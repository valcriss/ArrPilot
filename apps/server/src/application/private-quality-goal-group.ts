import { z } from "zod";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import { privateQualityProfileInput } from "./private-arr-quality-profile.js";
import {
  createVerifiedPrivateCatalogueRows,
  createVerifiedPrivateRadarrCollectionsReader,
  createVerifiedPrivateSonarrMonitoringSampleReader,
  createVerifiedRadarrMovieRegistrationObservation,
} from "./verified-arr-status.js";

const source = privateQualityProfileInput.shape.source;
const id = z.int().positive().max(2147483647);
export const qualityGoalGroupReference = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("sonarr-series"),
    source,
    seriesId: id,
    tvdbId: id,
  }),
  z.strictObject({
    kind: z.literal("radarr-collection"),
    source,
    collectionId: id,
    tmdbId: id,
  }),
  z.strictObject({ kind: z.literal("radarr-instance"), source }),
]);
type Reference = z.infer<typeof qualityGoalGroupReference>;
const entry = z.strictObject({ source, target: isolatedReleaseTarget });
type Entry = z.infer<typeof entry>;
export const qualityGoalGroupPreviewOutput = z.discriminatedUnion("state", [
  z
    .strictObject({
      state: z.literal("observed"),
      reference: qualityGoalGroupReference,
      targets: z.array(entry).min(1).max(25),
      knownCount: z.int().min(1).max(25),
    })
    .refine(
      (v) =>
        v.targets.length === v.knownCount &&
        v.targets.every((t) => t.source === v.reference.source),
    ),
  z.strictObject({
    state: z.enum(["empty", "limit", "unregistered", "unavailable"]),
    reference: qualityGoalGroupReference,
  }),
]);
type Preview = z.infer<typeof qualityGoalGroupPreviewOutput>;
function key(e: Entry) {
  const t = e.target;
  return JSON.stringify(
    t.kind === "film"
      ? [e.source, t.kind, t.movieId, t.tmdbId]
      : [
          e.source,
          t.kind,
          t.seriesId,
          t.episodeId,
          t.seasonNumber,
          t.episodeNumber,
        ],
  );
}
export function sameQualityGoalGroupTargets(a: Entry[], b: Entry[]) {
  const aa = a.map(key).sort(),
    bb = b.map(key).sort();
  return (
    aa.length === bb.length &&
    new Set(aa).size === aa.length &&
    new Set(bb).size === bb.length &&
    aa.every((v, i) => v === bb[i])
  );
}
export function projectQualityGoalGroup(
  reference: Reference,
  raw: unknown,
): Preview {
  const parsed = z.array(entry).safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.some(
      (v) =>
        v.source !== reference.source ||
        (reference.kind === "sonarr-series"
          ? v.target.kind !== "episode" ||
            v.target.seriesId !== reference.seriesId
          : v.target.kind !== "film"),
    )
  )
    return { state: "unavailable", reference };
  const targets = parsed.data;
  if (!targets.length) return { state: "empty", reference };
  if (targets.length > 25) return { state: "limit", reference };
  const nativeIds = targets.map((t) =>
    t.target.kind === "film" ? t.target.movieId : t.target.episodeId,
  );
  const positions = targets.map((t) =>
    t.target.kind === "film"
      ? String(t.target.tmdbId)
      : [t.target.seriesId, t.target.seasonNumber, t.target.episodeNumber].join(
          ":",
        ),
  );
  if (
    new Set(nativeIds).size !== targets.length ||
    new Set(positions).size !== targets.length
  )
    return { state: "unavailable", reference };
  if (!sameQualityGoalGroupTargets(targets, targets))
    return { state: "unavailable", reference };
  return { state: "observed", reference, targets, knownCount: targets.length };
}
type Options = Parameters<typeof createVerifiedPrivateCatalogueRows>[0];
type Input = Parameters<
  ReturnType<typeof createVerifiedPrivateCatalogueRows>
>[0];
type Permit = Parameters<
  ReturnType<typeof createVerifiedPrivateCatalogueRows>
>[1];
/** All observations are native, bounded, and source-fenced. A partial set is
 * never accepted as a goal's denominator. Collections reflect locally known members only. */
export async function observeQualityGoalGroup(
  options: Options,
  input: Input,
  permit: Permit,
  reference: Reference,
): Promise<Preview> {
  const unavailable = { state: "unavailable", reference } as const;
  if (
    input.instanceId !== reference.source ||
    !permit ||
    permit.signal.aborted ||
    !(await permit.canContinue())
  )
    return unavailable;
  if (reference.kind === "sonarr-series") {
    if (input.kind !== "Sonarr") return unavailable;
    const sample = await createVerifiedPrivateSonarrMonitoringSampleReader(
      options,
    )(input, permit, reference.seriesId, reference.tvdbId);
    if (!sample || !(await permit.canContinue())) return unavailable;
    return projectQualityGoalGroup(
      reference,
      sample.episodes.map((row) => ({
        source: reference.source,
        target: {
          kind: "episode",
          seriesId: reference.seriesId,
          episodeId: row.episodeId,
          seasonNumber: row.seasonNumber,
          episodeNumber: row.episodeNumber,
        },
      })),
    );
  }
  if (input.kind !== "Radarr") return unavailable;
  if (reference.kind === "radarr-instance") {
    const rows = await createVerifiedPrivateCatalogueRows(options)(
      input,
      permit,
    );
    if (!rows || !(await permit.canContinue())) return unavailable;
    if (rows.length > 25) return { state: "limit", reference };
    return projectQualityGoalGroup(
      reference,
      rows.map((row) => ({
        source: reference.source,
        target: {
          kind: "film",
          movieId: row.nativeId,
          tmdbId: row.canonicalId,
        },
      })),
    );
  }
  const query = {
    source: reference.source,
    selection: { mode: "tmdb", id: reference.tmdbId },
  };
  const read = createVerifiedPrivateRadarrCollectionsReader(options);
  const first = await read(input, permit, query);
  if (
    first?.state !== "detail" ||
    first.collection.nativeId !== reference.collectionId
  )
    return unavailable;
  if (first.collection.members.length > 25)
    return { state: "limit", reference };
  if (
    first.collection.members.some(
      (m) => m.registration !== "reported-registered",
    )
  )
    return { state: "unregistered", reference };
  const targets: Entry[] = [];
  for (const member of first.collection.members) {
    if (!(await permit.canContinue())) return unavailable;
    const registered = await createVerifiedRadarrMovieRegistrationObservation(
      options,
    )(input, permit, member.tmdbId);
    if (!registered) return unavailable;
    targets.push({
      source: reference.source,
      target: {
        kind: "film",
        movieId: registered.nativeMovieId,
        tmdbId: member.tmdbId,
      },
    });
  }
  const last = await read(input, permit, query);
  const members = (c: typeof first.collection) =>
    c.members.map((m) => [m.tmdbId, m.registration].join(":")).sort();
  if (
    last?.state !== "detail" ||
    last.collection.nativeId !== reference.collectionId ||
    JSON.stringify(members(first.collection)) !==
      JSON.stringify(members(last.collection)) ||
    !(await permit.canContinue())
  )
    return unavailable;
  return projectQualityGoalGroup(reference, targets);
}
