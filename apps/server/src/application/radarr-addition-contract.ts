import { createHash } from "node:crypto";
import { z } from "zod";
// Native shape qualified from MovieController, MovieResource and AddMovieService
// for Radarr v7.0.3.10918. No HTTP client or user-facing write tool here.
const id = z.int().positive().max(2147483647);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const uuid = z.uuidv4(),
  digest = z.string().regex(/^[0-9a-f]{64}$/u);
const safeTitle = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !/[\p{C}]/u.test(v));
const rootPath = z
  .string()
  .min(1)
  .max(256)
  .refine(
    (v) =>
      !/[\p{C}]/u.test(v) &&
      !/(?:^|[\\/])\.\.(?:[\\/]|$)/u.test(v) &&
      /^(?:[A-Za-z]:[\\/]|\/|\\\\[^\\]+\\[^\\]+)/u.test(v),
  );
export const movieAdditionIntent = z.strictObject({
  operationId: uuid,
  source,
  activationId: uuid,
  writeEpoch: uuid,
  tmdbId: id,
  profileId: id,
  folderId: id,
  tagIds: z
    .array(id)
    .max(30)
    .refine((v) => new Set(v).size === v.length),
  minimumAvailability: z.enum(["announced", "inCinemas", "released"]),
  mode: z.enum([
    "automatic-search",
    "manual-later",
    "monitor-only",
    "unmonitored",
  ]),
  evidenceDigest: digest,
  channel: z.enum(["web", "mcp"]),
});
export type MovieAdditionIntent = z.infer<typeof movieAdditionIntent>;
const boundEvidence = z.strictObject({
  source,
  activationId: uuid,
  writeEpoch: uuid,
  tmdbId: id,
  title: safeTitle,
  year: z.int().min(1800).max(9999).nullable(),
  profile: z.strictObject({
    id,
    label: z.string().min(1).max(120),
    nativeDigest: digest,
  }),
  folder: z.strictObject({ id, path: rootPath }),
  tags: z
    .array(z.strictObject({ id, label: z.string().min(1).max(120) }))
    .max(30)
    .refine((v) => new Set(v.map((x) => x.id)).size === v.length),
  observedRegistration: z.literal("not-observed"),
  excluded: z.literal(false),
});
export type MovieAdditionEvidence = z.infer<typeof boundEvidence>;
/** Digest all resolved identities/settings (including private root path and native
 * profile content digest) without returning or persisting raw provider/config data. */
export function bindMovieAdditionEvidence(intent: unknown, evidence: unknown) {
  const q = movieAdditionIntent.safeParse(intent),
    e = boundEvidence.safeParse(evidence);
  if (!q.success || !e.success) return null;
  const i = q.data,
    v = e.data;
  if (
    v.source !== i.source ||
    v.activationId !== i.activationId ||
    v.writeEpoch !== i.writeEpoch ||
    v.tmdbId !== i.tmdbId ||
    v.profile.id !== i.profileId ||
    v.folder.id !== i.folderId ||
    v.tags.length !== i.tagIds.length ||
    !v.tags.every((t) => i.tagIds.includes(t.id))
  )
    return null;
  const hash = createHash("sha256")
    .update(
      JSON.stringify([
        i.source,
        i.activationId,
        i.writeEpoch,
        i.tmdbId,
        v.title,
        v.year,
        v.profile.id,
        v.profile.label,
        v.profile.nativeDigest,
        v.folder.id,
        v.folder.path,
        [...v.tags].sort((a, b) => a.id - b.id).map((t) => [t.id, t.label]),
        i.minimumAvailability,
        i.mode,
      ]),
    )
    .digest("hex");
  return { hash, evidence: v };
}
export const nativeMovieAdditionPayload = z
  .strictObject({
    tmdbId: id,
    title: safeTitle,
    qualityProfileId: id,
    rootFolderPath: rootPath,
    monitored: z.boolean(),
    minimumAvailability: movieAdditionIntent.shape.minimumAvailability,
    tags: z
      .array(id)
      .max(30)
      .refine((v) => new Set(v).size === v.length),
    addOptions: z.strictObject({ searchForMovie: z.boolean() }),
  })
  .refine((v) => v.monitored || !v.addOptions.searchForMovie);
/** Internal construction only, based on a freshly revalidated evidence digest.
 * No caller-supplied path, raw MovieResource, arbitrary JSON, delete or update. */
export function buildNativeMovieAddition(intent: unknown, evidence: unknown) {
  const q = movieAdditionIntent.safeParse(intent),
    bound = bindMovieAdditionEvidence(intent, evidence);
  if (!q.success || !bound || bound.hash !== q.data.evidenceDigest) return null;
  const i = q.data,
    v = bound.evidence;
  return nativeMovieAdditionPayload.parse({
    tmdbId: i.tmdbId,
    title: v.title,
    qualityProfileId: i.profileId,
    rootFolderPath: v.folder.path,
    monitored: i.mode !== "unmonitored",
    minimumAvailability: i.minimumAvailability,
    tags: [...i.tagIds].sort((a, b) => a - b),
    addOptions: { searchForMovie: i.mode === "automatic-search" },
  });
}
export type NativeMovieAddition = NonNullable<
  ReturnType<typeof buildNativeMovieAddition>
>;
const response = z.object({
  id,
  tmdbId: id,
  qualityProfileId: id,
  rootFolderPath: rootPath,
  monitored: z.boolean(),
  minimumAvailability: movieAdditionIntent.shape.minimumAvailability,
  tags: z
    .array(id)
    .max(30)
    .refine((v) => new Set(v).size === v.length),
});
/** 201 and exact echoed settings are proof of registration only, not a search,
 * download or import. Other replies and malformed content are ambiguous. */
export function projectNativeMovieAdditionAcceptance(
  payload: NativeMovieAddition,
  status: number,
  raw: unknown,
) {
  const p = nativeMovieAdditionPayload.safeParse(payload),
    r = response.safeParse(raw);
  if (status !== 201 || !p.success || !r.success)
    return { state: "unknown" as const };
  const v = p.data,
    o = r.data;
  if (
    o.tmdbId !== v.tmdbId ||
    o.qualityProfileId !== v.qualityProfileId ||
    o.rootFolderPath !== v.rootFolderPath ||
    o.monitored !== v.monitored ||
    o.minimumAvailability !== v.minimumAvailability ||
    o.tags.length !== v.tags.length ||
    !o.tags.every((t) => v.tags.includes(t))
  )
    return { state: "unknown" as const };
  return {
    state: "accepted" as const,
    nativeMovieId: o.id,
    tmdbId: o.tmdbId,
    searchRequested: v.addOptions.searchForMovie,
    download: "not-verified" as const,
  };
}
