import { z } from "zod";
import { lookupPresence } from "./private-lookup-presence.js";
import {
  lookupPageFields,
  lookupPagination,
  validLookupObservationPage,
  validLookupPageRequest,
} from "./private-lookup-pagination.js";
import {
  projectRadarrLookupRating,
  radarrLookupRating,
} from "./private-lookup-rating.js";

// Contract verified against Radarr v7.0.3.10918 MovieLookupController,
// MovieResource and SkyHookProxy. This is metadata lookup, not release search.
export const privateRadarrLookupVersion = "7.0.3.10918";
export const privateRadarrLookupTimeoutMs = 8000;
export const maxPrivateRadarrLookupBytes = 512 * 1024;
const maxRows = 128;
const maxResults = 30;
const id = z.int().positive().max(2147483647);
const year = z.int().min(1800).max(9999);
const cleanTitle = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !/[\p{C}\u2028\u2029]/u.test(v));
const searchTitle = cleanTitle.refine(
  (v) =>
    v.length >= 2 &&
    v.length <= 100 &&
    !/(?:https?:\/\/|(?:tmdb|imdb|tvdb)(?:id)?\s*:|(?:imdb\.com|themoviedb\.org)\/)/iu.test(
      v,
    ),
);
const imdb = z.string().regex(/^tt[0-9]{7,12}$/u);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const privateRadarrLookupInput = z
  .strictObject({
    source,
    ...lookupPageFields,
    query: z.discriminatedUnion("mode", [
      z.strictObject({
        mode: z.literal("title"),
        title: searchTitle,
        year: year.optional(),
      }),
      z.strictObject({ mode: z.literal("tmdb"), id }),
      z.strictObject({ mode: z.literal("imdb"), id: imdb }),
    ]),
  })
  .refine(validLookupPageRequest);
export type PrivateRadarrLookupInput = z.infer<typeof privateRadarrLookupInput>;
const reportedMovieStatus = z.enum([
  "tba",
  "announced",
  "inCinemas",
  "released",
  "deleted",
]);
const collection = z.strictObject({ tmdbId: id, title: cleanTitle });
const nativeCollection = z.object({ tmdbId: id, title: cleanTitle });
const candidate = z.strictObject({
  tmdbId: id,
  imdbId: imdb.nullable(),
  title: cleanTitle,
  originalTitle: cleanTitle.nullable(),
  year: year.nullable(),
  overview: z
    .string()
    .max(1000)
    .refine((s) => [...s].length <= 500 && !/\p{C}/u.test(s))
    .nullable(),
  genres: z.array(cleanTitle).max(20).nullable(),
  runtime: z.int().min(1).max(1440).nullable(),
  rating: radarrLookupRating.nullable(),
  reportedStatus: reportedMovieStatus.nullable(),
  collection: collection.nullable(),
  excluded: z.boolean().nullable(),
  reportedNativeId: id.nullable(),
  registration: z.literal("not-checked"),
});
function lookupOutput(limit: number) {
  return z.discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable"), source }),
    z.strictObject({ state: z.literal("incompatible"), source }),
    z
      .strictObject({
        state: z.literal("observed"),
        source,
        observedAtMs: z.int().positive(),
        lookupVersion: z.literal(privateRadarrLookupVersion),
        candidates: z.array(candidate).max(limit),
        pagination: lookupPagination.optional(),
        matching: z.int().min(0).max(maxRows),
        conflicting: z.int().min(0).max(maxRows),
        truncated: z.boolean(),
        presence: z.literal("not-checked"),
        presenceCheck: lookupPresence.optional(),
      })
      .refine(
        (v) =>
          validLookupObservationPage(v) &&
          (v.presenceCheck === undefined ||
            (v.pagination !== undefined &&
              v.candidates.some(
                (c) => c.tmdbId === v.presenceCheck?.candidateId,
              ))) &&
          new Set(v.candidates.map((c) => c.tmdbId)).size ===
            v.candidates.length,
      ),
  ]);
}
export const privateRadarrLookupOutput = lookupOutput(maxResults);
const fullLookupOutput = lookupOutput(maxRows);
export type PrivateRadarrLookupOutput = z.infer<
  typeof privateRadarrLookupOutput
>;

/** Generate a single exact route; never accepts a URL or query fragment. */
export function privateRadarrLookupPath(raw: unknown) {
  const checked = privateRadarrLookupInput.safeParse(raw);
  if (!checked.success || checked.data.sessionId !== undefined) return null;
  const q = checked.data.query;
  const term =
    q.mode === "title"
      ? q.year === undefined
        ? q.title
        : `${q.title} ${q.year}`
      : `${q.mode}:${q.id}`;
  return `/api/v3/movie/lookup?${new URLSearchParams({ term }).toString()}` as const;
}
const optionalText = cleanTitle.nullish();
const nativeRow = z.object({
  tmdbId: id,
  title: cleanTitle,
  originalTitle: optionalText,
  year: z.union([year, z.literal(0)]).nullish(),
  imdbId: z.union([imdb, z.literal("")]).nullish(),
  id: z.union([id, z.literal(0)]).nullish(),
  isExcluded: z.boolean().nullish(),
  overview: z.string().max(16000).nullish(),
  genres: z.array(cleanTitle).max(20).nullish(),
  runtime: z.int().min(0).max(1440).nullish(),
  ratings: z.unknown().optional(),
  status: z.unknown().optional(),
  collection: z.unknown().optional(),
  alternateTitles: z
    .array(z.object({ title: cleanTitle }))
    .max(64)
    .nullish(),
});
const normal = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
/** Provider reply is not proof of local registration. Discard all paths,
 * URLs, images, file/quality/monitoring state and opaque provider fields. */
export function projectPrivateRadarrLookup(
  raw: unknown,
  bytes: Uint8Array,
  observedAtMs = Date.now(),
  captureAll = false,
): PrivateRadarrLookupOutput | null {
  const q = privateRadarrLookupInput.safeParse(raw);
  if (
    !q.success ||
    bytes.byteLength > maxPrivateRadarrLookupBytes ||
    !Number.isSafeInteger(observedAtMs) ||
    observedAtMs <= 0
  )
    return null;
  try {
    const parsed = z
      .array(nativeRow)
      .max(maxRows)
      .safeParse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      );
    if (!parsed.success) return null;
    const { source, query } = q.data;
    const rows = parsed.data;
    // An exact provider ID must not resolve an unrelated ID. Empty is only
    // the provider's observed reply; it is not proof of global absence.
    if (
      query.mode !== "title" &&
      rows.some((r) =>
        query.mode === "tmdb" ? r.tmdbId !== query.id : r.imdbId !== query.id,
      )
    )
      return null;
    const relevant = rows.filter(
      (r) =>
        query.mode !== "title" ||
        query.year === undefined ||
        r.year === query.year,
    );
    const counts = new Map<number, number>();
    for (const row of rows)
      counts.set(row.tmdbId, (counts.get(row.tmdbId) ?? 0) + 1);
    const ranked = relevant
      .map((r, i) => {
        const target = query.mode === "title" ? normal(query.title) : "";
        const title = normal(r.title),
          alt = [
            r.originalTitle ?? "",
            ...(r.alternateTitles ?? []).map((t) => t.title),
          ].map(normal);
        return {
          r,
          i,
          score:
            query.mode !== "title" || title === target
              ? 0
              : alt.includes(target)
                ? 1
                : [title, ...alt].some((t) => t.includes(target))
                  ? 2
                  : 3,
        };
      })
      .sort((a, b) => a.score - b.score || a.i - b.i);
    const unique = ranked.filter(({ r }) => counts.get(r.tmdbId) === 1);
    const limit = captureAll ? maxRows : maxResults;
    const matches = unique.slice(0, limit).map(({ r }) => ({
      tmdbId: r.tmdbId,
      imdbId: r.imdbId || null,
      title: r.title,
      originalTitle: r.originalTitle ?? null,
      year: r.year || null,
      overview: r.overview
        ? Array.from(
            r.overview.replace(/\p{C}/gu, " ").replace(/\s+/gu, " ").trim(),
          )
            .slice(0, 500)
            .join("") || null
        : null,
      genres: r.genres ?? null,
      runtime: r.runtime || null,
      rating: projectRadarrLookupRating(r.ratings),
      reportedStatus: reportedMovieStatus.safeParse(r.status).data ?? null,
      collection: nativeCollection.safeParse(r.collection).data ?? null,
      excluded: r.isExcluded ?? null,
      reportedNativeId: r.id || null,
      registration: "not-checked" as const,
    }));
    const out = (
      captureAll ? fullLookupOutput : privateRadarrLookupOutput
    ).safeParse({
      state: "observed",
      source,
      observedAtMs,
      lookupVersion: privateRadarrLookupVersion,
      candidates: matches,
      matching: relevant.length,
      conflicting: ranked.length - unique.length,
      truncated: unique.length > limit,
      presence: "not-checked",
    });
    return out.success ? out.data : null;
  } catch {
    return null;
  }
}
