import { customPreferenceReadArgs } from "./custom-web-action-policy.js";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { createPrivateRead } from "./private-arr-draft-inspection.js";
import {
  createVerifiedArrStatus,
  createVerifiedPrivateWebCatalogue,
  createVerifiedRadarrStreamProbe,
} from "./verified-arr-status.js";
import {
  libraryGenreKeys,
  type LibraryRowMetadata,
  type LibraryGenre,
} from "./private-library-metadata.js";

const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const preferenceGenres = libraryGenreKeys.filter(
  (g): g is Exclude<LibraryGenre, "other"> => g !== "other",
);
const genre = z.enum(preferenceGenres);
const genreList = z
  .array(genre)
  .max(preferenceGenres.length)
  .refine((a) => new Set(a).size === a.length);
const fields = z
  .strictObject({
    likedGenres: genreList,
    excludedGenres: genreList,
    minimumRatingTenths: z.int().min(0).max(100).nullable(),
    endedSeriesOnly: z.boolean(),
  })
  .refine((v) => !v.likedGenres.some((g) => v.excludedGenres.includes(g)));
const preference = fields
  .safeExtend({
    version: z.int().min(0).max(2147483647),
    updatedAtMs: z.int().positive().nullable(),
  })
  .refine((p) => (p.version === 0) === (p.updatedAtMs === null));
export const privateLibraryTasteInput = z.strictObject({ source });
export const privateLibraryTasteWriteInput = z.strictObject({
  source,
  expectedVersion: z.int().min(0).max(2147483646),
  preference: fields,
  confirmedByUser: z.literal(true),
});
export const privateLibraryTasteOutput = z.union([
  z.strictObject({
    state: z.literal(["visible", "saved"]),
    source,
    preference,
    canEdit: z.boolean(),
    effect: z.literal("own-account-local-only"),
  }),
  z.strictObject({ state: z.literal(["unavailable", "conflict", "invalid"]) }),
]);
const fileState = z.literal(["reported", "none", "unknown"]);
export const privateLibraryCandidatesInput = z.strictObject({
  source,
  fileState: z.literal(["reported", "all", "none"]).default("reported"),
  page: z.int().min(1).max(500).default(1),
});
const candidate = z.strictObject({
  title: z.string().min(1).max(160),
  year: z.int().min(0).max(9999),
  canonicalId: z.int().positive().max(2147483647).nullable(),
  kind: z.literal(["radarr", "sonarr"]),
  fileState,
  genreKeys: z
    .array(z.literal(libraryGenreKeys))
    .max(libraryGenreKeys.length)
    .nullable(),
  matchedLikedGenres: z.array(genre).max(preferenceGenres.length),
  rating: z
    .strictObject({
      provider: z.literal(["tmdb", "sonarr-reported"]),
      tenths: z.int().min(0).max(100),
    })
    .nullable(),
  endedSeries: z.boolean().nullable(),
});
const count = z.int().min(0).max(10_000);
export const privateLibraryCandidatesOutput = z
  .strictObject({
    source,
    kind: z.literal(["radarr", "sonarr"]),
    scope: z.literal("observed-source-copies-only"),
    observedAt: z.iso.datetime(),
    preferenceVersion: z.int().min(0).max(2147483647),
    fileState: privateLibraryCandidatesInput.shape.fileState.unwrap(),
    page: z.int().positive().max(500),
    total: count,
    nextPage: z.int().positive().max(500).nullable(),
    coverage: z.strictObject({
      observed: count,
      excludedFileState: count,
      excludedGenre: count,
      unknownGenre: count,
      belowRating: count,
      unknownRating: count,
      notEnded: count,
      unknownSeriesStatus: count,
    }),
    rows: z.array(candidate).max(20),
  })
  .refine(
    (v) =>
      v.total +
        v.coverage.excludedFileState +
        v.coverage.excludedGenre +
        v.coverage.unknownGenre +
        v.coverage.belowRating +
        v.coverage.unknownRating +
        v.coverage.notEnded +
        v.coverage.unknownSeriesStatus ===
        v.coverage.observed &&
      v.rows.length ===
        Math.max(0, Math.min(20, v.total - (v.page - 1) * 20)) &&
      v.nextPage === (v.page * 20 < v.total ? v.page + 1 : null) &&
      v.rows.every(
        (r) =>
          r.kind === v.kind &&
          (v.fileState === "all" || v.fileState === r.fileState) &&
          r.matchedLikedGenres.every((g) => r.genreKeys?.includes(g)) &&
          (r.rating === null ||
            r.rating.provider ===
              (r.kind === "radarr" ? "tmdb" : "sonarr-reported")) &&
          (r.kind === "sonarr" || r.endedSeries === null),
      ),
  );
export function matchesLibraryTaste(
  value: z.infer<typeof privateLibraryTasteOutput>,
  input:
    | z.infer<typeof privateLibraryTasteInput>
    | z.infer<typeof privateLibraryTasteWriteInput>,
) {
  if (!("source" in value)) return value.state !== "unavailable";
  if (value.source !== input.source) return false;
  if (value.state === "saved")
    return (
      "expectedVersion" in input &&
      value.canEdit &&
      value.preference.version === input.expectedVersion + 1 &&
      JSON.stringify(
        preferenceGenres.filter((g) =>
          input.preference.likedGenres.includes(g),
        ),
      ) === JSON.stringify(value.preference.likedGenres) &&
      JSON.stringify(
        preferenceGenres.filter((g) =>
          input.preference.excludedGenres.includes(g),
        ),
      ) === JSON.stringify(value.preference.excludedGenres) &&
      input.preference.minimumRatingTenths ===
        value.preference.minimumRatingTenths &&
      input.preference.endedSeriesOnly === value.preference.endedSeriesOnly
    );
  return !("expectedVersion" in input);
}
export function matchesLibraryCandidates(
  v: z.infer<typeof privateLibraryCandidatesOutput>,
  q: z.infer<typeof privateLibraryCandidatesInput>,
) {
  return (
    v.source === q.source && v.fileState === q.fileState && v.page === q.page
  );
}

type BaseRow = {
  id: number;
  title: string;
  year: number;
  canonicalId?: number;
} & LibraryRowMetadata;
type Catalogue =
  | { kind: "radarr"; library: { movies: (BaseRow & { hasFile: boolean })[] } }
  | {
      kind: "sonarr";
      library: { series: (BaseRow & { reportedEpisodeFiles?: number })[] };
    };
/** Deterministic local ranking, no inference and no native write. Unknown evidence
 * cannot satisfy an explicit exclusion, rating minimum or ended-only filter. */
export function projectLibraryCandidates(
  catalogue: Catalogue,
  q: z.infer<typeof privateLibraryCandidatesInput>,
  p: z.infer<typeof preference>,
  observedAt: string,
) {
  const coverage = {
    observed: 0,
    excludedFileState: 0,
    excludedGenre: 0,
    unknownGenre: 0,
    belowRating: 0,
    unknownRating: 0,
    notEnded: 0,
    unknownSeriesStatus: 0,
  };
  const sourceRows =
    catalogue.kind === "radarr"
      ? catalogue.library.movies.map((r) => ({
          ...r,
          fileState: r.hasFile ? ("reported" as const) : ("none" as const),
        }))
      : catalogue.library.series.map((r) => ({
          ...r,
          fileState:
            r.reportedEpisodeFiles === undefined
              ? ("unknown" as const)
              : r.reportedEpisodeFiles === 0
                ? ("none" as const)
                : ("reported" as const),
        }));
  const rows: z.infer<typeof candidate>[] = [];
  for (const raw of sourceRows) {
    coverage.observed++;
    if (q.fileState !== "all" && raw.fileState !== q.fileState) {
      coverage.excludedFileState++;
      continue;
    }
    const genres = raw.genreKeys ?? null;
    if (genres?.some((g) => g !== "other" && p.excludedGenres.includes(g))) {
      coverage.excludedGenre++;
      continue;
    }
    if (p.excludedGenres.length && (!genres || genres.includes("other"))) {
      coverage.unknownGenre++;
      continue;
    }
    const rating = raw.rating ?? null;
    if (p.minimumRatingTenths !== null) {
      if (!rating) {
        coverage.unknownRating++;
        continue;
      }
      if (rating.tenths < p.minimumRatingTenths) {
        coverage.belowRating++;
        continue;
      }
    }
    if (catalogue.kind === "sonarr" && p.endedSeriesOnly) {
      if (raw.endedSeries === undefined) {
        coverage.unknownSeriesStatus++;
        continue;
      }
      if (!raw.endedSeries) {
        coverage.notEnded++;
        continue;
      }
    }
    const item = candidate.safeParse({
      title: raw.title,
      year: raw.year,
      canonicalId: raw.canonicalId ?? null,
      kind: catalogue.kind,
      fileState: raw.fileState,
      genreKeys: genres,
      matchedLikedGenres: p.likedGenres.filter((g) => genres?.includes(g)),
      rating,
      endedSeries:
        catalogue.kind === "sonarr" ? (raw.endedSeries ?? null) : null,
    });
    if (!item.success) return null;
    rows.push(item.data);
  }
  rows.sort(
    (a, b) =>
      b.matchedLikedGenres.length - a.matchedLikedGenres.length ||
      (b.rating?.tenths ?? -1) - (a.rating?.tenths ?? -1) ||
      (a.title < b.title ? -1 : a.title > b.title ? 1 : 0) ||
      (a.canonicalId ?? 0) - (b.canonicalId ?? 0),
  );
  const out = privateLibraryCandidatesOutput.safeParse({
    source: q.source,
    kind: catalogue.kind,
    scope: "observed-source-copies-only",
    observedAt,
    preferenceVersion: p.version,
    fileState: q.fileState,
    page: q.page,
    total: rows.length,
    nextPage: q.page * 20 < rows.length ? q.page + 1 : null,
    coverage,
    rows: rows.slice((q.page - 1) * 20, q.page * 20),
  });
  return out.success ? out.data : null;
}
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runLibraryTastePreference"
>;
type ReadOptions = Parameters<typeof createPrivateRead>[0];
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];
type WriteGuard = (
  actor: string,
  source: string,
  revision: string,
) => Uint8Array | null;

// A fresh candidate run may materialize an entire bounded catalogue. One
// candidate read across all local Web/MCP callers per process, no waiting queue.
let candidateReadActive = false;
export function createPrivateLibraryTaste(
  options: ReadOptions & { store: ReadOptions["store"] & Store },
) {
  const withActive = createPrivateRead(options);
  const unavailable = { state: "unavailable" } as const;
  async function preferenceRead(
    actor: string,
    input: unknown,
    permission: Permission,
  ) {
    const q = privateLibraryTasteInput.safeParse(input);
    if (!q.success) return unavailable;
    const observed = await withActive(
      actor,
      q.data.source,
      permission,
      async (_r, _i, permit, revision) =>
        (await permit.canContinue())
          ? options.store.runLibraryTastePreference(
              actor,
              "read",
              {
                source: q.data.source,
                revision,
              },
              ...customPreferenceReadArgs(permission.customRead),
            )
          : null,
    );
    if (
      observed.state !== "available" ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return unavailable;
    const result = observed.value;
    if (result.state !== "visible") return unavailable;
    const checked = privateLibraryTasteOutput.safeParse({
      ...result,
      source: q.data.source,
      effect: "own-account-local-only",
    });
    return checked.success && matchesLibraryTaste(checked.data, q.data)
      ? checked.data
      : unavailable;
  }
  async function save(
    actor: string,
    input: unknown,
    permission: Permission,
    sessionToken?: string,
    guard?: WriteGuard,
  ) {
    const q = privateLibraryTasteWriteInput.safeParse(input);
    if (!q.success) return unavailable;
    const digest = sessionToken ? readWebSessionDigest(sessionToken) : null;
    if (!digest && !guard) return unavailable;
    try {
      // Binding lookup without a native request. DB performs synchronous final authorization and CAS.
      const observed = await withActive(
        actor,
        q.data.source,
        permission,
        async (_r, _i, permit, revision) =>
          (await permit.canContinue()) ? { revision } : null,
      );
      if (
        observed.state !== "available" ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return unavailable;
      const result = await options.store.runLibraryTastePreference(
        actor,
        "save",
        {
          source: q.data.source,
          revision: observed.value.revision,
          expectedVersion: q.data.expectedVersion,
          preference: q.data.preference,
        },
        digest ?? undefined,
        guard,
        ...(permission.customRead ? ([permission.customRead] as const) : []),
      );
      if (result.state === "conflict" || result.state === "invalid")
        return { state: result.state };
      if (result.state !== "saved") return unavailable;
      const checked = privateLibraryTasteOutput.safeParse({
        ...result,
        source: q.data.source,
        effect: "own-account-local-only",
      });
      return checked.success && matchesLibraryTaste(checked.data, q.data)
        ? checked.data
        : unavailable;
    } finally {
      digest?.fill(0);
    }
  }
  async function candidates(
    actor: string,
    input: unknown,
    permission: Permission,
  ) {
    const q = privateLibraryCandidatesInput.safeParse(input);
    if (!q.success || permission.signal.aborted || candidateReadActive)
      return null;
    candidateReadActive = true;
    try {
      const result = await withActive(
        actor,
        q.data.source,
        permission,
        async (read, target, permit, revision) => {
          const p = await options.store.runLibraryTastePreference(
            actor,
            "read",
            {
              source: q.data.source,
              revision,
            },
            ...customPreferenceReadArgs(permission.customRead),
          );
          if (p.state !== "visible" || !(await permit.canContinue()))
            return null;
          const status = await createVerifiedArrStatus(read)(target, permit);
          if (status.state !== "reachable" || !(await permit.canContinue()))
            return null;
          const stream =
            target.kind === "Radarr"
              ? await createVerifiedRadarrStreamProbe(read, true)(
                  target,
                  permit,
                )
              : null;
          const catalogue =
            target.kind === "Radarr"
              ? stream?.state === "movies-streamed"
                ? {
                    kind: "radarr" as const,
                    library: { movies: stream.movies },
                  }
                : null
              : await createVerifiedPrivateWebCatalogue(read, true)(
                  target,
                  permit,
                );
          if (
            !catalogue ||
            !("kind" in catalogue) ||
            !(await permit.canContinue())
          )
            return null;
          const after = await options.store.runLibraryTastePreference(
            actor,
            "read",
            { source: q.data.source, revision },
            ...customPreferenceReadArgs(permission.customRead),
          );
          if (
            after.state !== "visible" ||
            after.preference.version !== p.preference.version ||
            !(await permit.canContinue())
          )
            return null;
          const parsed = preference.safeParse(p.preference);
          if (!parsed.success) return null;
          return projectLibraryCandidates(
            catalogue,
            q.data,
            parsed.data,
            new Date().toISOString(),
          );
        },
      );
      return result.state === "available" &&
        result.value !== null &&
        !permission.signal.aborted &&
        (await permission.stillSignedIn()) &&
        matchesLibraryCandidates(result.value, q.data)
        ? result.value
        : null;
    } finally {
      candidateReadActive = false;
    }
  }
  return { read: preferenceRead, save, candidates };
}
