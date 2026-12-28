import { z } from "zod";

// Radarr v7.0.3.10918 CollectionController, CollectionResource and
// CollectionMovieResource. Only the local, already-known collection catalogue;
// no lookup of absent collections, no refresh or collection monitoring writes.
export const privateRadarrCollectionsVersion = "7.0.3.10918";
export const maxPrivateRadarrCollectionsBytes = 1024 * 1024;
export const privateRadarrCollectionsTimeoutMs = 8000;
const maxCollections = 100;
const maxMembersPerCollection = 200;
const maxMembersTotal = 2000;
const id = z.int().positive().max(2147483647);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const title = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !/[\p{C}\u2028\u2029]/u.test(value));
const year = z.int().min(1800).max(9999);
const imdbId = z.string().regex(/^tt[0-9]{7,12}$/u);
export const privateRadarrCollectionsInput = z.strictObject({
  source,
  selection: z.discriminatedUnion("mode", [
    z.strictObject({ mode: z.literal("known") }),
    z.strictObject({ mode: z.literal("tmdb"), id }),
  ]),
});
export type PrivateRadarrCollectionsInput = z.infer<
  typeof privateRadarrCollectionsInput
>;

const member = z.strictObject({
  tmdbId: id,
  title,
  imdbId: imdbId.nullable(),
  year: year.nullable(),
  releaseState: z.enum([
    "tba",
    "announced",
    "inCinemas",
    "released",
    "deleted",
    "unknown",
  ]),
  registration: z.enum(["reported-registered", "reported-not-registered"]),
  excluded: z.boolean(),
  file: z.literal("not-checked"),
});
const summary = z
  .strictObject({
    nativeId: id,
    tmdbId: id,
    title,
    monitored: z.boolean(),
    searchOnAdd: z.boolean(),
    knownMemberCount: z.int().min(0).max(maxMembersPerCollection),
    registeredCount: z.int().min(0).max(maxMembersPerCollection),
    notRegisteredCount: z.int().min(0).max(maxMembersPerCollection),
    excludedCount: z.int().min(0).max(maxMembersPerCollection),
    metadataCompleteness: z.literal("not-established"),
  })
  .refine(
    (row) =>
      row.knownMemberCount === row.registeredCount + row.notRegisteredCount &&
      row.excludedCount <= row.knownMemberCount,
  );
const detail = summary
  .safeExtend({
    members: z.array(member).max(maxMembersPerCollection),
  })
  .refine(
    (row) =>
      row.knownMemberCount === row.members.length &&
      row.registeredCount ===
        row.members.filter(
          (value) => value.registration === "reported-registered",
        ).length &&
      row.excludedCount ===
        row.members.filter((value) => value.excluded).length &&
      new Set(row.members.map((value) => value.tmdbId)).size ===
        row.members.length,
  );
const observation = {
  source,
  observedAtMs: z.int().positive(),
  version: z.literal(privateRadarrCollectionsVersion),
  catalogueScope: z.literal("known-by-this-radarr"),
  fileEvidence: z.literal("not-checked"),
};
export const privateRadarrCollectionsOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable"), source }),
  z.strictObject({ state: z.literal("incompatible"), source }),
  z.strictObject({
    state: z.literal("not-reported"),
    ...observation,
    collectionTmdbId: id,
  }),
  z
    .strictObject({
      state: z.literal("known"),
      ...observation,
      collections: z.array(summary).max(maxCollections),
    })
    .refine(
      (value) =>
        new Set(value.collections.map((row) => row.tmdbId)).size ===
          value.collections.length &&
        new Set(value.collections.map((row) => row.nativeId)).size ===
          value.collections.length &&
        value.collections.reduce((sum, row) => sum + row.knownMemberCount, 0) <=
          maxMembersTotal,
    ),
  z.strictObject({
    state: z.literal("detail"),
    ...observation,
    collection: detail,
  }),
]);
export type PrivateRadarrCollectionsOutput = z.infer<
  typeof privateRadarrCollectionsOutput
>;

export function privateRadarrCollectionsPath(raw: unknown) {
  const request = privateRadarrCollectionsInput.safeParse(raw);
  if (!request.success) return null;
  const selection = request.data.selection;
  return selection.mode === "known"
    ? ("/api/v3/collection" as const)
    : (`/api/v3/collection?tmdbId=${selection.id}` as const);
}

const nativeMember = z.object({
  tmdbId: id,
  title,
  imdbId: z.union([imdbId, z.literal("")]).nullish(),
  year: z.union([year, z.literal(0)]).nullish(),
  status: z.string().max(40).nullish(),
  isExisting: z.boolean(),
  isExcluded: z.boolean(),
});
const nativeCollection = z.object({
  id,
  tmdbId: id,
  title,
  monitored: z.boolean(),
  searchOnAdd: z.boolean(),
  movies: z.array(nativeMember).max(maxMembersPerCollection),
});
const releaseState = member.shape.releaseState;
type NativeCollection = z.infer<typeof nativeCollection>;

function projectSummary(row: NativeCollection) {
  const registeredCount = row.movies.filter((movie) => movie.isExisting).length;
  return {
    nativeId: row.id,
    tmdbId: row.tmdbId,
    title: row.title,
    monitored: row.monitored,
    searchOnAdd: row.searchOnAdd,
    knownMemberCount: row.movies.length,
    registeredCount,
    notRegisteredCount: row.movies.length - registeredCount,
    excludedCount: row.movies.filter((movie) => movie.isExcluded).length,
    metadataCompleteness: "not-established" as const,
  };
}

/** A collection member's native isExisting flag is registration evidence, not
 * evidence of a file, availability or a complete external collection. Never
 * expose folder, images, URLs, overview, profile, tags or raw provider values. */
export function projectPrivateRadarrCollections(
  raw: unknown,
  bytes: Uint8Array,
  observedAtMs = Date.now(),
): PrivateRadarrCollectionsOutput | null {
  const request = privateRadarrCollectionsInput.safeParse(raw);
  if (
    !request.success ||
    bytes.byteLength > maxPrivateRadarrCollectionsBytes ||
    !Number.isSafeInteger(observedAtMs) ||
    observedAtMs <= 0
  )
    return null;
  try {
    const rows = z
      .array(nativeCollection)
      .max(maxCollections)
      .safeParse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      );
    if (!rows.success) return null;
    const values = rows.data;
    const { source: sourceId, selection } = request.data;
    if (
      new Set(values.map((row) => row.id)).size !== values.length ||
      new Set(values.map((row) => row.tmdbId)).size !== values.length ||
      values.reduce((sum, row) => sum + row.movies.length, 0) >
        maxMembersTotal ||
      values.some(
        (row) =>
          new Set(row.movies.map((movie) => movie.tmdbId)).size !==
          row.movies.length,
      ) ||
      (selection.mode === "tmdb" &&
        (values.length > 1 ||
          values.some((row) => row.tmdbId !== selection.id)))
    )
      return null;
    const context = {
      source: sourceId,
      observedAtMs,
      version: privateRadarrCollectionsVersion,
      catalogueScope: "known-by-this-radarr" as const,
      fileEvidence: "not-checked" as const,
    };
    const exact = values[0];
    const projected =
      selection.mode === "known"
        ? {
            state: "known",
            ...context,
            collections: values.map(projectSummary),
          }
        : !exact
          ? {
              state: "not-reported",
              ...context,
              collectionTmdbId: selection.id,
            }
          : {
              state: "detail",
              ...context,
              collection: {
                ...projectSummary(exact),
                members: exact.movies.map((movie) => {
                  const status = releaseState.safeParse(movie.status);
                  return {
                    tmdbId: movie.tmdbId,
                    title: movie.title,
                    imdbId: movie.imdbId || null,
                    year: movie.year || null,
                    releaseState: status.success ? status.data : "unknown",
                    registration: movie.isExisting
                      ? "reported-registered"
                      : "reported-not-registered",
                    excluded: movie.isExcluded,
                    file: "not-checked",
                  };
                }),
              },
            };
    const output = privateRadarrCollectionsOutput.safeParse(projected);
    return output.success ? output.data : null;
  } catch {
    return null;
  }
}

/** Enforce the requested source and shape at every Web/MCP boundary. */
export function matchesPrivateRadarrCollections(
  result: PrivateRadarrCollectionsOutput,
  request: PrivateRadarrCollectionsInput,
): boolean {
  if (result.source !== request.source) return false;
  if (result.state === "unavailable" || result.state === "incompatible")
    return true;
  if (request.selection.mode === "known") return result.state === "known";
  return (
    (result.state === "detail" &&
      result.collection.tmdbId === request.selection.id) ||
    (result.state === "not-reported" &&
      result.collectionTmdbId === request.selection.id)
  );
}
