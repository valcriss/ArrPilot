import { createHash } from "node:crypto";
import { z } from "zod";

// Radarr v7.0.3.10918: MovieEditorController.SaveAll, MovieEditorResource.
// The narrower editor route changes only supplied fields, unlike PUT movie/{id}
// which maps a full MovieResource. CollectionController.UpdateCollections
// additionally queues RefreshCollections; RefreshCollectionService.SyncCollectionMovies
// adds every eligible missing movie, not only titles discovered in the future.
export const movieMonitoringNativeVersion = "7.0.3.10918";
const id = z.int().positive().max(2147483647);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const uuid = z.uuidv4();
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const title = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !/[\p{C}]/u.test(v));
const safePath = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (v) =>
      !/[\p{C}]/u.test(v) &&
      !/(?:^|[\\/])\.\.(?:[\\/]|$)/u.test(v) &&
      /^(?:[A-Za-z]:[\\/]|\/|\\\\[^\\]+\\[^\\]+)/u.test(v),
  );
const availability = z.enum(["tba", "announced", "inCinemas", "released"]);
const tags = z
  .array(id)
  .max(128)
  .refine((v) => new Set(v).size === v.length);
export const movieMonitoringTarget = z.strictObject({
  source,
  tmdbId: id,
  nativeMovieId: id,
});
export const movieMonitoringIntent = movieMonitoringTarget.extend({
  operationId: uuid,
  activationId: uuid,
  writeEpoch: uuid,
  revision: digest,
  monitored: z.boolean(),
  evidenceDigest: digest,
  channel: z.enum(["web", "mcp"]),
});
export type MovieMonitoringIntent = z.infer<typeof movieMonitoringIntent>;

const nativeRegistration = z.object({
  id,
  tmdbId: id,
  title,
  year: z.union([z.int().min(1800).max(9999), z.literal(0)]),
  monitored: z.boolean(),
  qualityProfileId: id,
  minimumAvailability: availability,
  path: safePath,
  rootFolderPath: safePath,
  tags,
  hasFile: z.boolean().nullable().optional(),
});
export const movieMonitoringEvidence = movieMonitoringTarget.extend({
  title,
  year: z.int().min(1800).max(9999).nullable(),
  monitored: z.boolean(),
  profileId: id,
  minimumAvailability: availability,
  tagIds: tags,
  configurationDigest: digest,
  hasFile: z.boolean().nullable(),
});
export type MovieMonitoringEvidence = z.infer<typeof movieMonitoringEvidence>;
const sha = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");

// Exact GET movie?tmdbId=<id> only. Missing, mismatched and malformed
// registrations all fail closed; an opaque digest protects paths/configuration
// without exposing them to the caller or storing them in the command journal.
export function readExactRadarrMovieMonitoring(
  target: unknown,
  bytes: Uint8Array,
) {
  const q = movieMonitoringTarget.safeParse(target);
  if (
    !q.success ||
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength > 256 * 1024
  )
    return null;
  try {
    const rows = z
      .array(nativeRegistration)
      .length(1)
      .safeParse(
        JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(bytes)),
      );
    if (!rows.success) return null;
    const r = rows.data[0]!;
    if (r.id !== q.data.nativeMovieId || r.tmdbId !== q.data.tmdbId)
      return null;
    const sortedTags = [...r.tags].sort((a, b) => a - b);
    return movieMonitoringEvidence.parse({
      ...q.data,
      title: r.title,
      year: r.year || null,
      monitored: r.monitored,
      profileId: r.qualityProfileId,
      minimumAvailability: r.minimumAvailability,
      tagIds: sortedTags,
      hasFile: r.hasFile ?? null,
      configurationDigest: sha([
        r.id,
        r.tmdbId,
        r.qualityProfileId,
        r.minimumAvailability,
        r.path,
        r.rootFolderPath,
        sortedTags,
      ]),
    });
  } catch {
    return null;
  }
}
export function bindMovieMonitoringEvidence(
  intent: unknown,
  evidence: unknown,
) {
  const q = movieMonitoringIntent.safeParse(intent);
  const e = movieMonitoringEvidence.safeParse(evidence);
  if (!q.success || !e.success) return null;
  const i = q.data,
    v = e.data;
  if (
    i.source !== v.source ||
    i.tmdbId !== v.tmdbId ||
    i.nativeMovieId !== v.nativeMovieId
  )
    return null;
  return {
    hash: sha([
      i.source,
      i.activationId,
      i.writeEpoch,
      i.revision,
      i.tmdbId,
      i.nativeMovieId,
      v.monitored,
      v.configurationDigest,
      i.monitored,
    ]),
    evidence: v,
  };
}

// One native id per request, no path/profile/tags/search/delete/move options.
// The eventual group implementation must independently admit each target.
export const nativeMovieMonitoringPayload = z.strictObject({
  movieIds: z.tuple([id]),
  monitored: z.boolean(),
  moveFiles: z.literal(false),
});
export type NativeMovieMonitoring = z.infer<
  typeof nativeMovieMonitoringPayload
>;
export function buildNativeMovieMonitoring(intent: unknown, evidence: unknown) {
  const i = movieMonitoringIntent.safeParse(intent);
  const bound = bindMovieMonitoringEvidence(intent, evidence);
  if (
    !i.success ||
    !bound ||
    i.data.evidenceDigest !== bound.hash ||
    i.data.monitored === bound.evidence.monitored
  )
    return null;
  return nativeMovieMonitoringPayload.parse({
    movieIds: [i.data.nativeMovieId],
    monitored: i.data.monitored,
    moveFiles: false,
  });
}
const nativeEditorResult = z
  .array(z.object({ id, tmdbId: id, monitored: z.boolean() }))
  .length(1);
export function projectNativeMovieMonitoringAcceptance(
  intent: unknown,
  status: number,
  raw: unknown,
) {
  const i = movieMonitoringIntent.safeParse(intent);
  const rows = nativeEditorResult.safeParse(raw);
  if (!i.success || status !== 200 || !rows.success)
    return { state: "unknown" as const };
  const r = rows.data[0]!;
  if (
    r.id !== i.data.nativeMovieId ||
    r.tmdbId !== i.data.tmdbId ||
    r.monitored !== i.data.monitored
  )
    return { state: "unknown" as const };
  // The result is not yet a fresh observation, nor a download/search result.
  return {
    state: "accepted" as const,
    nativeMovieId: r.id,
    tmdbId: r.tmdbId,
    monitored: r.monitored,
  };
}
export function matchesMovieMonitoringObservation(
  intent: unknown,
  before: unknown,
  after: unknown,
) {
  const i = movieMonitoringIntent.safeParse(intent),
    b = bindMovieMonitoringEvidence(intent, before);
  const a = movieMonitoringEvidence.safeParse(after);
  if (!i.success || !b || b.hash !== i.data.evidenceDigest || !a.success)
    return false;
  return (
    a.data.source === i.data.source &&
    a.data.tmdbId === i.data.tmdbId &&
    a.data.nativeMovieId === i.data.nativeMovieId &&
    a.data.monitored === i.data.monitored &&
    a.data.configurationDigest === b.evidence.configurationDigest
  );
}

export function movieMonitoringObservationDigest(raw: unknown) {
  const e = movieMonitoringEvidence.safeParse(raw);
  if (!e.success) return null;
  const v = e.data;
  return sha([
    v.source,
    v.tmdbId,
    v.nativeMovieId,
    v.monitored,
    v.configurationDigest,
  ]);
}
export function expectedMovieMonitoringObservation(
  intent: unknown,
  before: unknown,
) {
  const i = movieMonitoringIntent.safeParse(intent);
  const b = bindMovieMonitoringEvidence(intent, before);
  if (
    !i.success ||
    !b ||
    b.hash !== i.data.evidenceDigest ||
    b.evidence.monitored === i.data.monitored
  )
    return null;
  const observationDigest = movieMonitoringObservationDigest({
    ...b.evidence,
    monitored: i.data.monitored,
  });
  return observationDigest
    ? { observationDigest, beforeMonitored: b.evidence.monitored }
    : null;
}
export function matchesMovieMonitoringDigest(
  expected: unknown,
  observation: unknown,
) {
  return (
    typeof expected === "string" &&
    digest.safeParse(expected).success &&
    movieMonitoringObservationDigest(observation) === expected
  );
}
/** Radarr monitoring of a collection is not future-only. Its bulk update
 * enqueues a refresh and can register all missing eligible known titles,
 * searching too if SearchOnAdd is configured. Do not silently substitute
 * that broader action for a requested future-only rule. */
export function collectionFutureOnlyMonitoringCapability(version: unknown) {
  return version === movieMonitoringNativeVersion
    ? {
        state: "unsupported" as const,
        reason: "also-adds-eligible-known-movies" as const,
      }
    : { state: "unknown" as const, reason: "unqualified-version" as const };
}
