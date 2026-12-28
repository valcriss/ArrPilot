import { z } from "zod";
import {
  privateRadarrLookupInput,
  privateRadarrLookupOutput,
} from "./private-radarr-title-lookup.js";

// A consultative observation, never approval or a persistent action receipt.
const id = z.int().positive().max(2147483647);
const source = privateRadarrLookupInput.shape.source;
const label = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine(
    (v) =>
      !/[\p{C}<>\\/]/u.test(v) &&
      !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(v),
  );
const title = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !/\p{C}/u.test(v));
const reference = z.strictObject({ id, label });
// Radarr ships this exact profile name by default; it is a display label,
// not a path. Keep the exception narrowly scoped to profiles and retain
// the raw native profile digest for confirmation.
const profileLabel = z.union([z.literal("HD - 720p/1080p"), label]);
const profileReference = z.strictObject({ id, label: profileLabel });
const uniqueIds = (rows: readonly { id: number }[]) =>
  new Set(rows.map((r) => r.id)).size === rows.length;
const references = z.strictObject({
  profiles: z.array(profileReference).max(64).refine(uniqueIds),
  folders: z.array(reference).max(64).refine(uniqueIds),
  tags: z.array(reference).max(128).refine(uniqueIds),
});
export const movieAdditionSelection = z.strictObject({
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
});
export const privateRadarrMoviePreparationInput = z.strictObject({
  source,
  tmdbId: id,
  selection: movieAdditionSelection.optional(),
});
export type PrivateRadarrMoviePreparationInput = z.infer<
  typeof privateRadarrMoviePreparationInput
>;
const existing = z.strictObject({
  nativeId: id,
  tmdbId: id,
  title,
  year: z.int().min(1800).max(9999).nullable(),
  monitored: z.boolean().nullable(),
  profileId: id.nullable(),
  fileState: z.enum(["reported", "none", "unknown"]),
  quality: label.nullable(),
});
const selected = z.strictObject({
  tmdbId: id,
  title,
  year: z.int().min(1800).max(9999).nullable(),
  imdbId: z
    .string()
    .regex(/^tt[0-9]{7,12}$/u)
    .nullable(),
});
const base = { source, tmdbId: id };
const ready = {
  ...base,
  movie: selected,
  references,
  registration: z.literal("not-observed"),
  authorization: z.literal("not-granted"),
  observedAtMs: z.int().positive(),
};
const settings = z.strictObject({
  profile: profileReference,
  folder: reference,
  tags: z.array(reference).max(30).refine(uniqueIds),
  minimumAvailability: movieAdditionSelection.shape.minimumAvailability,
  mode: movieAdditionSelection.shape.mode,
  monitored: z.boolean(),
  searchForMovie: z.boolean(),
  futureAutomaticSearchPossible: z.boolean(),
});
export const privateRadarrMoviePreparationOutput = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable"), ...base }),
    z.strictObject({ state: z.literal("incompatible"), ...base }),
    z.strictObject({
      state: z.literal("existing"),
      ...base,
      movie: existing,
      registration: z.literal("observed"),
      authorization: z.literal("not-granted"),
    }),
    z.strictObject({ state: z.literal("metadata-not-resolved"), ...base }),
    z.strictObject({ state: z.literal("registration-conflict"), ...base }),
    z.strictObject({ state: z.literal("metadata-excluded"), ...base }),
    z.strictObject({ state: z.literal("choose-settings"), ...ready }),
    z.strictObject({ state: z.literal("settings-unavailable"), ...ready }),
    z.strictObject({ state: z.literal("prepared"), ...ready, settings }),
  ])
  .refine((v) => {
    if ("movie" in v && v.movie.tmdbId !== v.tmdbId) return false;
    if (v.state !== "prepared") return true;
    const s = v.settings,
      same = (
        a: { id: number; label: string },
        b: { id: number; label: string },
      ) => a.id === b.id && a.label === b.label;
    return (
      s.monitored === (s.mode !== "unmonitored") &&
      s.futureAutomaticSearchPossible === s.monitored &&
      s.searchForMovie === (s.mode === "automatic-search") &&
      v.references.profiles.some((x) => same(x, s.profile)) &&
      v.references.folders.some((x) => same(x, s.folder)) &&
      s.tags.every((t) => v.references.tags.some((x) => same(x, t)))
    );
  });
export type PrivateRadarrMoviePreparationOutput = z.infer<
  typeof privateRadarrMoviePreparationOutput
>;

const nativeRow = z.object({
  id,
  tmdbId: id,
  title,
  year: z.union([z.int().min(1800).max(9999), z.literal(0)]).nullish(),
  monitored: z.boolean().nullish(),
  qualityProfileId: z.union([id, z.literal(0)]).nullish(),
  hasFile: z.boolean().nullish(),
  movieFile: z
    .object({
      quality: z.object({ quality: z.object({ name: label }) }).nullish(),
    })
    .nullish()
    .catch(undefined),
});
const read = (bytes: Uint8Array, maxBytes = 256 * 1024): unknown => {
  if (bytes.byteLength > maxBytes) return null;
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
};
/** Only an exact, bounded /movie?tmdbId response is evidence; reject broad or malformed replies. */
export function readExactRadarrRegistration(tmdbId: number, bytes: Uint8Array) {
  if (!id.safeParse(tmdbId).success) return null;
  const parsed = z.array(nativeRow).max(1).safeParse(read(bytes));
  if (!parsed.success) return null;
  const row = parsed.data[0];
  if (!row) return { state: "not-observed" as const };
  if (row.tmdbId !== tmdbId) return null;
  return {
    state: "existing" as const,
    movie: {
      nativeId: row.id,
      tmdbId: row.tmdbId,
      title: row.title,
      year: row.year || null,
      monitored: row.monitored ?? null,
      profileId: row.qualityProfileId || null,
      fileState:
        row.hasFile === true
          ? ("reported" as const)
          : row.hasFile === false
            ? ("none" as const)
            : ("unknown" as const),
      quality:
        row.hasFile === true
          ? (row.movieFile?.quality?.quality.name ?? null)
          : null,
    },
  };
}
/** Root folder labels are only the final segment. Native paths are never returned or accepted. */
export function readRadarrPreparationReferences(
  profileBytes: Uint8Array,
  folderBytes: Uint8Array,
  tagBytes: Uint8Array,
) {
  const p = z
    .array(z.object({ id, name: profileLabel }))
    .max(64)
    .safeParse(read(profileBytes));
  const f = z
    .array(z.object({ id, path: z.string().min(1).max(256) }))
    .max(64)
    .safeParse(read(folderBytes));
  const t = z
    .array(z.object({ id, label }))
    .max(128)
    .safeParse(read(tagBytes, 128 * 1024));
  if (!p.success || !f.success || !t.success) return null;
  const result = references.safeParse({
    profiles: p.data.map((r) => ({ id: r.id, label: r.name })),
    folders: f.data.map((r) => ({
      id: r.id,
      label: r.path.split(/[\\/]/u).filter(Boolean).at(-1) ?? `Folder ${r.id}`,
    })),
    tags: t.data,
  });
  return result.success ? result.data : null;
}
/** Evaluate the selected ID against one live source and fresh reference snapshot. */
export function projectRadarrMoviePreparation(
  request: unknown,
  registration: ReturnType<typeof readExactRadarrRegistration>,
  lookup: unknown,
  refs: unknown,
  observedAtMs = Date.now(),
): PrivateRadarrMoviePreparationOutput | null {
  const input = privateRadarrMoviePreparationInput.safeParse(request);
  if (
    !input.success ||
    !Number.isSafeInteger(observedAtMs) ||
    observedAtMs <= 0
  )
    return null;
  const { source, tmdbId, selection } = input.data;
  const base = { source, tmdbId };
  if (!registration) return { state: "unavailable", ...base };
  if (registration.state === "existing") {
    const checked = existing.safeParse(registration.movie);
    if (!checked.success || checked.data.tmdbId !== tmdbId)
      return { state: "unavailable", ...base };
    return {
      state: "existing",
      ...base,
      movie: checked.data,
      registration: "observed",
      authorization: "not-granted",
    };
  }
  const metadata = privateRadarrLookupOutput.safeParse(lookup);
  if (
    !metadata.success ||
    metadata.data.source !== source ||
    metadata.data.state === "unavailable"
  )
    return { state: "unavailable", ...base };
  if (metadata.data.state === "incompatible")
    return { state: "incompatible", ...base };
  const candidates = metadata.data.candidates;
  if (
    candidates.length !== 1 ||
    metadata.data.conflicting !== 0 ||
    metadata.data.truncated ||
    candidates[0]?.tmdbId !== tmdbId
  )
    return { state: "metadata-not-resolved", ...base };
  const movie = candidates[0];
  if (movie.reportedNativeId !== null)
    return { state: "registration-conflict", ...base };
  if (movie.excluded === true) return { state: "metadata-excluded", ...base };
  const referencesResult = references.safeParse(refs);
  if (!referencesResult.success) return { state: "unavailable", ...base };
  const raw = {
    ...base,
    movie: {
      tmdbId: movie.tmdbId,
      title: movie.title,
      year: movie.year,
      imdbId: movie.imdbId,
    },
    references: referencesResult.data,
    registration: "not-observed" as const,
    authorization: "not-granted" as const,
    observedAtMs,
  };
  if (!selection) return { state: "choose-settings", ...raw };
  const profile = raw.references.profiles.find(
      (r) => r.id === selection.profileId,
    ),
    folder = raw.references.folders.find((r) => r.id === selection.folderId),
    tags = raw.references.tags.filter((r) => selection.tagIds.includes(r.id));
  if (!profile || !folder || tags.length !== selection.tagIds.length)
    return { state: "settings-unavailable", ...raw };
  const monitored = selection.mode !== "unmonitored";
  return {
    state: "prepared",
    ...raw,
    settings: {
      profile,
      folder,
      tags,
      minimumAvailability: selection.minimumAvailability,
      mode: selection.mode,
      monitored,
      searchForMovie: selection.mode === "automatic-search",
      futureAutomaticSearchPossible: monitored,
    },
  };
}
