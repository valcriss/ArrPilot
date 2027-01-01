import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  audioChannels,
  audioCodec,
  dynamicRange,
  videoCodec,
  trackLanguage,
  libraryFileMetadata,
  libraryFileQualityMetadata,
  libraryLocalFileId,
  libraryCustomFormatScore,
} from "./private-library-file-metadata.js";
import {
  libraryGenreKeys,
  libraryRuntime,
  librarySeasonNumber,
  librarySeriesStructure,
  declaredSeriesCoverage,
  projectDeclaredSeriesCoverage,
  libraryTagIds,
  libraryProfileId,
  libraryPersonName,
  libraryCastNames,
} from "./private-library-metadata.js";
import {
  createPrivateLibraryGroupRead,
  privateLibraryOverviewInput,
  type LibrarySourceData,
  type NativeLibraryVersion,
} from "./private-library-overview.js";
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const count = z.int().min(0).max(20000),
  id = z.int().positive().max(2147483647);
const bytes = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
const kind = z.literal(["all", "film", "series"]);
const cursor = z.string().regex(/^[a-f0-9]{32}$/u);
const genre = z.enum(libraryGenreKeys);
const resolution = z.literal([480, 576, 720, 1080, 2160]);
const fileState = z.literal(["reported", "none", "unknown"]);
const filter = z
  .strictObject({
    title: z.string().trim().min(1).max(100).optional(),
    yearFrom: z.int().min(1800).max(9999).optional(),
    yearTo: z.int().min(1800).max(9999).optional(),
    minRuntimeMinutes: libraryRuntime.optional(),
    maxRuntimeMinutes: libraryRuntime.optional(),
    director: libraryPersonName.optional(),
    cast: libraryPersonName.optional(),
    tagId: libraryProfileId.optional(),
    qualityProfileId: libraryProfileId.optional(),
    configuredCutoffId: libraryProfileId.optional(),
    fileQualityId: libraryLocalFileId.optional(),
    customFormatId: libraryLocalFileId.optional(),
    minCustomFormatScore: libraryCustomFormatScore.optional(),
    maxCustomFormatScore: libraryCustomFormatScore.optional(),
    videoCodec: videoCodec.optional(),
    dynamicRange: dynamicRange.optional(),
    audioCodec: audioCodec.optional(),
    audioLanguage: trackLanguage.optional(),
    audioChannels: audioChannels.optional(),
    subtitleLanguage: trackLanguage.optional(),
    genres: z
      .array(genre)
      .min(1)
      .max(10)
      .refine((a) => new Set(a).size === a.length)
      .optional(),
    minRatingTenths: z.int().min(0).max(100).optional(),
    monitored: z.boolean().optional(),
    fileState: fileState.optional(),
    resolution: resolution.optional(),
    addedFrom: z.iso.date().optional(),
    addedTo: z.iso.date().optional(),
    minDeclaredBytes: bytes.optional(),
    maxDeclaredBytes: bytes.optional(),
    seriesStatus: z.literal(["ended", "continuing"]).optional(),
    seasonNumber: librarySeasonNumber.optional(),
    declaredSeriesCoverage: declaredSeriesCoverage.optional(),
  })
  .refine(
    (f) =>
      (f.yearFrom === undefined ||
        f.yearTo === undefined ||
        f.yearFrom <= f.yearTo) &&
      (f.minRuntimeMinutes === undefined ||
        f.maxRuntimeMinutes === undefined ||
        f.minRuntimeMinutes <= f.maxRuntimeMinutes) &&
      (f.addedFrom === undefined ||
        f.addedTo === undefined ||
        f.addedFrom <= f.addedTo) &&
      (f.minDeclaredBytes === undefined ||
        f.maxDeclaredBytes === undefined ||
        f.minDeclaredBytes <= f.maxDeclaredBytes) &&
      (f.minCustomFormatScore === undefined ||
        f.maxCustomFormatScore === undefined ||
        f.minCustomFormatScore <= f.maxCustomFormatScore),
  );
export const privateLibrarySearchInput = z.strictObject({
  sources: privateLibraryOverviewInput.shape.sources,
  kind: kind.default("all"),
  filters: filter.default({}),
  sort: z.literal(["title", "year", "added", "declared-size"]).default("title"),
  sortDirection: z.literal(["asc", "desc"]).default("asc"),
  pageSize: z.int().min(1).max(100).default(20),
  cursor: cursor.optional(),
});
export const privateLibrarySearchExportInput = privateLibrarySearchInput.extend(
  {
    format: z.enum(["json", "csv"]).default("json"),
  },
);
type Query = z.infer<typeof privateLibrarySearchInput>;
function scopedIds(q: Query) {
  return (
    q.sources.length === 1 ||
    (q.filters.tagId === undefined &&
      q.filters.qualityProfileId === undefined &&
      q.filters.configuredCutoffId === undefined &&
      q.filters.fileQualityId === undefined &&
      q.filters.customFormatId === undefined &&
      q.filters.minCustomFormatScore === undefined &&
      q.filters.maxCustomFormatScore === undefined)
  );
}
const responseMaxBytes = 512 * 1024;
const rating = z.strictObject({
  provider: z.literal(["tmdb", "sonarr-reported"]),
  tenths: z.int().min(0).max(100),
});
const row = z.strictObject({
  source,
  kind: z.literal(["film", "series"]),
  nativeId: id,
  canonicalId: id.nullable(),
  title: z.string().min(1).max(160),
  year: z.int().min(0).max(9999),
  runtimeMinutes: libraryRuntime.nullable(),
  director: libraryPersonName.nullable(),
  cast: libraryCastNames.nullable(),
  tagIds: libraryTagIds.nullable(),
  qualityProfileId: libraryProfileId.nullable(),
  configuredCutoffId: libraryProfileId.nullable(),
  fileMetadata: libraryFileMetadata.nullable(),
  fileQualityMetadata: libraryFileQualityMetadata.optional(),
  monitored: z.boolean(),
  fileState,
  resolution: resolution.nullable(),
  declaredBytes: bytes.nullable(),
  declaredEpisodeFiles: z.int().min(0).max(2147483647).nullable(),
  addedAt: z.iso.datetime().nullable(),
  genres: z.array(genre).max(libraryGenreKeys.length).nullable(),
  rating: rating.nullable(),
  seriesStatus: z.literal(["ended", "continuing"]).nullable(),
  seriesStructure: librarySeriesStructure.optional(),
  declaredSeriesCoverage: declaredSeriesCoverage.optional(),
});
const entry = z.discriminatedUnion("state", [
  z.strictObject({ source, state: z.literal("unavailable") }),
  z
    .strictObject({
      source,
      state: z.literal("observed"),
      kind: z.literal(["film", "series"]),
      observedAt: z.iso.datetime(),
      scanned: count,
      matched: count,
      excluded: count,
      unknownFilter: count,
      otherKind: count,
    })
    .refine(
      (v) =>
        v.scanned === v.matched + v.excluded + v.unknownFilter + v.otherKind,
    ),
]);
export const privateLibrarySearchOutput = z
  .strictObject({
    basis: z.literal("fresh-authorized-source-copy-search"),
    observedAt: z.iso.datetime(),
    sources: z.array(entry).min(1).max(2),
    partial: z.boolean(),
    kind,
    filters: filter,
    sort: privateLibrarySearchInput.shape.sort.unwrap(),
    sortDirection: privateLibrarySearchInput.shape.sortDirection.unwrap(),
    pageSize: z.int().min(1).max(100),
    offset: count,
    total: count,
    nextCursor: cursor.nullable(),
    continuationUnavailable: z.boolean(),
    responseLimited: z.boolean(),
    physicalFileEvidence: z.literal("not-checked"),
    rows: z.array(row).max(100),
  })
  .refine((v) => {
    const observed = v.sources.filter((s) => s.state === "observed");
    const q = {
      sources: v.sources.map((s) => s.source),
      kind: v.kind,
      filters: v.filters,
      sort: v.sort,
      sortDirection: v.sortDirection,
      pageSize: v.pageSize,
    };
    return (
      scopedIds(q) &&
      observed.length > 0 &&
      new Set(v.sources.map((s) => s.source)).size === v.sources.length &&
      v.partial ===
        (observed.length !== v.sources.length ||
          observed.some((s) => s.unknownFilter > 0)) &&
      v.total === observed.reduce((n, s) => n + s.matched, 0) &&
      Buffer.byteLength(JSON.stringify(v)) <= responseMaxBytes &&
      (v.responseLimited
        ? v.rows.length > 0 &&
          v.rows.length < Math.max(0, Math.min(v.pageSize, v.total - v.offset))
        : v.rows.length ===
          Math.max(0, Math.min(v.pageSize, v.total - v.offset))) &&
      (v.offset + v.rows.length < v.total
        ? (v.nextCursor !== null) !== v.continuationUnavailable
        : v.nextCursor === null && !v.continuationUnavailable) &&
      new Set(v.rows.map((r) => r.source + ":" + r.nativeId)).size ===
        v.rows.length &&
      v.rows.every(
        (r, i) =>
          observed.some(
            (s) => s.source === r.source && s.kind === r.kind && s.matched > 0,
          ) &&
          (v.kind === "all" || r.kind === v.kind) &&
          (r.configuredCutoffId === null || r.qualityProfileId !== null) &&
          (r.fileMetadata === null ||
            (r.kind === "film" && r.fileState === "reported")) &&
          (r.fileQualityMetadata === undefined ||
            (r.kind === "film" && r.fileState === "reported")) &&
          (r.seriesStructure === undefined
            ? r.declaredSeriesCoverage === undefined
            : r.kind === "series" &&
              r.declaredSeriesCoverage ===
                projectDeclaredSeriesCoverage(
                  r.seriesStructure.declaredTotalEpisodes,
                  r.declaredEpisodeFiles,
                )) &&
          criterion(r, v.filters) === true &&
          (i === 0 || compare(v.rows[i - 1]!, r, q) < 0),
      )
    );
  });
// The CSV page has an explicit summary record even when it contains zero copies.
const csvMaxBytes = 1024 * 1024;
export const privateLibrarySearchCsvOutput = z.strictObject({
  format: z.literal("csv"),
  fileName: z.literal("arrpilot-library-search.csv"),
  mimeType: z.literal("text/csv;charset=utf-8"),
  basis: z.literal("fresh-authorized-source-copy-search"),
  observedAt: z.iso.datetime(),
  sources: z.array(entry).min(1).max(2),
  partial: z.boolean(),
  kind,
  filters: filter,
  sort: privateLibrarySearchInput.shape.sort.unwrap(),
  sortDirection: privateLibrarySearchInput.shape.sortDirection.unwrap(),
  pageSize: z.int().min(1).max(100),
  offset: count,
  total: count,
  rowCount: z.int().min(0).max(100),
  nextCursor: cursor.nullable(),
  continuationUnavailable: z.boolean(),
  responseLimited: z.boolean(),
  physicalFileEvidence: z.literal("not-checked"),
  csv: z.string().refine((value) => Buffer.byteLength(value) <= csvMaxBytes),
});
type SearchPage = z.infer<typeof privateLibrarySearchOutput>;

/** Export only one freshly observed, validated page. Never export internal paths
 * or opaque continuation handles in the file; the SDK response retains them. */
export function projectLibrarySearchCsv(raw: SearchPage) {
  const validated = privateLibrarySearchOutput.safeParse(raw);
  if (!validated.success) return null;
  const { rows, ...page } = validated.data;
  const meta = [
    "record_type",
    "basis",
    "observed_at",
    "partial",
    "total_matches",
    "offset",
    "page_size",
    "page_copies",
    "has_next_page",
    "continuation_unavailable",
    "response_limited",
    "physical_file_evidence",
    "search_kind",
    "filters",
    "sort",
    "sort_direction",
    "source_coverage",
  ];
  const fields = [
    "source",
    "kind",
    "native_id",
    "canonical_id",
    "title",
    "year",
    "runtime_minutes",
    "director",
    "cast",
    "tag_ids",
    "quality_profile_id",
    "configured_cutoff_id",
    "file_metadata",
    "file_quality_metadata",
    "monitored",
    "file_state",
    "resolution",
    "declared_bytes",
    "declared_episode_files",
    "added_at",
    "genres",
    "rating",
    "series_status",
    "series_structure",
    "declared_series_coverage",
  ];
  const encode = (value: string | number | boolean | null) => {
    let str = value === null ? "" : String(value);
    // Escape formula-like strings even behind whitespace/control characters.
    // Always double internal quotes and quote the entire cell (RFC 4180).
    if (
      typeof value === "string" &&
      (/^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u.test(str) || /^[\t\r\n]/u.test(str))
    )
      str = "'" + str;
    return '"' + str.replace(/"/gu, '""') + '"';
  };
  const json = (value: unknown) =>
    value === null ? null : JSON.stringify(value);
  const summary = [
    "summary",
    page.basis,
    page.observedAt,
    page.partial,
    page.total,
    page.offset,
    page.pageSize,
    rows.length,
    page.nextCursor !== null,
    page.continuationUnavailable,
    page.responseLimited,
    page.physicalFileEvidence,
    page.kind,
    json(page.filters),
    page.sort,
    page.sortDirection,
    json(page.sources),
    ...fields.map(() => null),
  ];
  const copies = rows.map((r) => [
    "copy",
    ...meta.slice(1).map(() => null),
    r.source,
    r.kind,
    r.nativeId,
    r.canonicalId,
    r.title,
    r.year,
    r.runtimeMinutes,
    r.director,
    json(r.cast),
    json(r.tagIds),
    r.qualityProfileId,
    r.configuredCutoffId,
    json(r.fileMetadata),
    json(r.fileQualityMetadata ?? null),
    r.monitored,
    r.fileState,
    r.resolution,
    r.declaredBytes,
    r.declaredEpisodeFiles,
    r.addedAt,
    json(r.genres),
    json(r.rating),
    r.seriesStatus,
    json(r.seriesStructure ?? null),
    r.declaredSeriesCoverage ?? null,
  ]);
  const csv =
    [[...meta, ...fields], summary, ...copies]
      .map((record) => record.map(encode).join(","))
      .join("\r\n") + "\r\n";
  const result = privateLibrarySearchCsvOutput.safeParse({
    ...page,
    format: "csv",
    fileName: "arrpilot-library-search.csv",
    mimeType: "text/csv;charset=utf-8",
    rowCount: rows.length,
    csv,
  });
  return result.success ? result.data : null;
}
type SearchRow = z.infer<typeof row>;
type Criterion = true | false | null;
function criterion(r: SearchRow, f: Query["filters"]): Criterion {
  const c: Criterion[] = [];
  if (f.title !== undefined)
    c.push(
      r.title.toLocaleLowerCase("en").includes(f.title.toLocaleLowerCase("en")),
    );
  if (f.yearFrom !== undefined)
    c.push(r.year === 0 ? null : r.year >= f.yearFrom);
  if (f.yearTo !== undefined) c.push(r.year === 0 ? null : r.year <= f.yearTo);
  if (f.minRuntimeMinutes !== undefined)
    c.push(
      r.runtimeMinutes === null
        ? null
        : r.runtimeMinutes >= f.minRuntimeMinutes,
    );
  if (f.maxRuntimeMinutes !== undefined)
    c.push(
      r.runtimeMinutes === null
        ? null
        : r.runtimeMinutes <= f.maxRuntimeMinutes,
    );
  const nameMatches = (name: string, query: string) =>
    name.toLocaleLowerCase("en").includes(query.toLocaleLowerCase("en"));
  if (f.director !== undefined)
    c.push(r.director === null ? null : nameMatches(r.director, f.director));
  if (f.cast !== undefined)
    c.push(
      r.cast === null
        ? null
        : r.cast.some((name) => nameMatches(name, f.cast!)),
    );
  if (f.tagId !== undefined)
    c.push(r.tagIds === null ? null : r.tagIds.includes(f.tagId));
  if (f.qualityProfileId !== undefined)
    c.push(
      r.qualityProfileId === null
        ? null
        : r.qualityProfileId === f.qualityProfileId,
    );
  if (f.configuredCutoffId !== undefined)
    c.push(
      r.configuredCutoffId === null
        ? null
        : r.configuredCutoffId === f.configuredCutoffId,
    );
  const fq = r.fileQualityMetadata;
  if (f.fileQualityId !== undefined)
    c.push(
      r.fileState === "none"
        ? false
        : fq?.qualityId == null
          ? null
          : fq.qualityId === f.fileQualityId,
    );
  if (f.customFormatId !== undefined)
    c.push(
      r.fileState === "none"
        ? false
        : fq?.customFormatIds == null
          ? null
          : fq.customFormatIds.includes(f.customFormatId),
    );
  if (f.minCustomFormatScore !== undefined)
    c.push(
      r.fileState === "none"
        ? false
        : fq?.customFormatScore == null
          ? null
          : fq.customFormatScore >= f.minCustomFormatScore,
    );
  if (f.maxCustomFormatScore !== undefined)
    c.push(
      r.fileState === "none"
        ? false
        : fq?.customFormatScore == null
          ? null
          : fq.customFormatScore <= f.maxCustomFormatScore,
    );
  const technical = r.fileMetadata;
  const valueMatches = <T>(
    value: T | null | undefined,
    filter: T | undefined,
  ): Criterion =>
    filter === undefined
      ? true
      : value === null || value === undefined
        ? null
        : value === filter;
  const combine = (values: Criterion[]): Criterion =>
    values.includes(false) ? false : values.includes(null) ? null : true;
  const any = (values: Criterion[]): Criterion =>
    values.includes(true) ? true : values.includes(null) ? null : false;
  // When a file is explicitly absent the criterion is false. Aggregate series and
  // unknown embedded film metadata are unknown, not invented or inferred.
  const hasTechnicalFilter =
    f.videoCodec !== undefined ||
    f.dynamicRange !== undefined ||
    f.audioCodec !== undefined ||
    f.audioLanguage !== undefined ||
    f.audioChannels !== undefined ||
    f.subtitleLanguage !== undefined;
  if (hasTechnicalFilter) {
    if (r.fileState === "none") c.push(false);
    else if (technical === null) c.push(null);
    else {
      c.push(
        valueMatches(technical.videoCodec, f.videoCodec),
        valueMatches(technical.dynamicRange, f.dynamicRange),
      );
      if (
        f.audioCodec !== undefined ||
        f.audioLanguage !== undefined ||
        f.audioChannels !== undefined
      )
        c.push(
          technical.audioTracks === null
            ? null
            : any(
                technical.audioTracks.map((track) =>
                  combine([
                    valueMatches(track.codec, f.audioCodec),
                    valueMatches(track.language, f.audioLanguage),
                    valueMatches(track.channels, f.audioChannels),
                  ]),
                ),
              ),
        );
      if (f.subtitleLanguage !== undefined)
        c.push(
          technical.subtitleLanguages === null
            ? null
            : any(
                technical.subtitleLanguages.map((lang) =>
                  valueMatches(lang, f.subtitleLanguage),
                ),
              ),
        );
    }
  }
  if (f.genres !== undefined)
    c.push(
      r.genres === null ? null : f.genres.every((g) => r.genres!.includes(g)),
    );
  if (f.minRatingTenths !== undefined)
    c.push(r.rating === null ? null : r.rating.tenths >= f.minRatingTenths);
  if (f.monitored !== undefined) c.push(r.monitored === f.monitored);
  if (f.fileState !== undefined) c.push(r.fileState === f.fileState);
  if (f.resolution !== undefined)
    c.push(
      r.resolution === null
        ? r.fileState === "none"
          ? false
          : null
        : r.resolution === f.resolution,
    );
  if (f.addedFrom !== undefined)
    c.push(r.addedAt === null ? null : r.addedAt.slice(0, 10) >= f.addedFrom);
  if (f.addedTo !== undefined)
    c.push(r.addedAt === null ? null : r.addedAt.slice(0, 10) <= f.addedTo);
  if (f.minDeclaredBytes !== undefined)
    c.push(
      r.declaredBytes === null ? null : r.declaredBytes >= f.minDeclaredBytes,
    );
  if (f.maxDeclaredBytes !== undefined)
    c.push(
      r.declaredBytes === null ? null : r.declaredBytes <= f.maxDeclaredBytes,
    );
  if (f.seriesStatus !== undefined)
    c.push(
      r.kind !== "series"
        ? false
        : r.seriesStatus === null
          ? null
          : r.seriesStatus === f.seriesStatus,
    );
  if (f.seasonNumber !== undefined)
    c.push(
      r.kind !== "series"
        ? false
        : r.seriesStructure?.seasonNumbers == null
          ? null
          : r.seriesStructure.seasonNumbers.includes(f.seasonNumber),
    );
  if (f.declaredSeriesCoverage !== undefined) {
    const coverage = r.declaredSeriesCoverage ?? "unknown";
    c.push(
      r.kind !== "series"
        ? false
        : f.declaredSeriesCoverage === "unknown"
          ? coverage === "unknown"
          : coverage === "unknown"
            ? null
            : coverage === f.declaredSeriesCoverage,
    );
  }
  return c.includes(false) ? false : c.includes(null) ? null : true;
}
function toRow(
  source: string,
  kind: "film" | "series",
  r: NativeLibraryVersion,
) {
  return row.safeParse({
    source,
    kind,
    nativeId: r.nativeId,
    canonicalId: r.canonicalId,
    title: r.title,
    year: r.year,
    runtimeMinutes: r.runtimeMinutes ?? null,
    director: r.director ?? null,
    cast: r.cast ?? null,
    tagIds: r.tagIds ?? null,
    qualityProfileId: r.qualityProfileId ?? null,
    configuredCutoffId:
      r.qualityProfileId === undefined ? null : (r.configuredCutoffId ?? null),
    fileMetadata:
      kind === "film" && r.fileState === "reported"
        ? (r.fileMetadata ?? null)
        : null,
    ...(kind === "film" && r.fileState === "reported" && r.fileQualityMetadata
      ? { fileQualityMetadata: r.fileQualityMetadata }
      : {}),
    monitored: r.monitored,
    fileState: r.fileState,
    resolution: r.resolution,
    declaredBytes: r.declaredBytes,
    declaredEpisodeFiles: r.declaredEpisodeFiles,
    addedAt: r.addedAt,
    genres: r.genreKeys ?? null,
    rating: r.rating ?? null,
    seriesStatus:
      r.endedSeries === undefined
        ? null
        : r.endedSeries
          ? "ended"
          : "continuing",
    ...(kind === "series" && r.seriesStructure
      ? {
          seriesStructure: r.seriesStructure,
          declaredSeriesCoverage: projectDeclaredSeriesCoverage(
            r.seriesStructure.declaredTotalEpisodes,
            r.declaredEpisodeFiles,
          ),
        }
      : {}),
  });
}
function compare(a: SearchRow, b: SearchRow, q: Query) {
  const key = (r: SearchRow) =>
    q.sort === "title"
      ? r.title.toLocaleLowerCase("en")
      : q.sort === "year"
        ? r.year || null
        : q.sort === "added"
          ? r.addedAt
          : r.declaredBytes;
  const x = key(a),
    y = key(b);
  const c =
    x === null
      ? y === null
        ? 0
        : 1
      : y === null
        ? -1
        : (typeof x === "number" && typeof y === "number"
            ? x - y
            : String(x) < String(y)
              ? -1
              : String(x) > String(y)
                ? 1
                : 0) * (q.sortDirection === "asc" ? 1 : -1);
  return (
    c ||
    q.sources.indexOf(a.source) - q.sources.indexOf(b.source) ||
    a.nativeId - b.nativeId
  );
}
export function projectLibrarySearch(
  q: Query,
  observations: (LibrarySourceData | null)[],
  observedAt: string,
  offset: number,
  issue: (offset: number) => string | null,
) {
  if (
    !scopedIds(q) ||
    observations.length !== q.sources.length ||
    !count.safeParse(offset).success
  )
    return null;
  const sources: z.infer<typeof entry>[] = [];
  const rows: SearchRow[] = [];
  for (const [i, s] of observations.entries()) {
    const source = q.sources[i]!;
    if (!s) {
      sources.push({ source, state: "unavailable" });
      continue;
    }
    if (
      s.source !== source ||
      !s.versionRows ||
      s.versionRows.length !== s.rows.length ||
      s.versionRows.length > 10000 ||
      new Set(s.versionRows.map((r) => r.nativeId)).size !==
        s.versionRows.length
    )
      return null;
    const k = s.kind === "radarr" ? "film" : "series";
    let matched = 0,
      excluded = 0,
      unknownFilter = 0,
      otherKind = 0;
    for (const v of s.versionRows) {
      if (q.kind !== "all" && q.kind !== k) {
        otherKind++;
        continue;
      }
      const parsed = toRow(source, k, v);
      if (!parsed.success) return null;
      const result = criterion(parsed.data, q.filters);
      if (result === null) unknownFilter++;
      else if (result === false) excluded++;
      else {
        matched++;
        rows.push(parsed.data);
      }
    }
    sources.push({
      source,
      kind: k,
      state: "observed",
      observedAt: s.observedAt,
      scanned: s.versionRows.length,
      matched,
      excluded,
      unknownFilter,
      otherKind,
    });
  }
  if (!sources.some((s) => s.state === "observed")) return null;
  rows.sort((a, b) => compare(a, b, q));
  const page = rows.slice(offset, offset + q.pageSize);
  const base = {
    basis: "fresh-authorized-source-copy-search",
    observedAt,
    sources,
    partial: sources.some(
      (s) =>
        s.state === "unavailable" ||
        (s.state === "observed" && s.unknownFilter > 0),
    ),
    kind: q.kind,
    filters: q.filters,
    sort: q.sort,
    sortDirection: q.sortDirection,
    pageSize: q.pageSize,
    offset,
    total: rows.length,
    physicalFileEvidence: "not-checked" as const,
  };
  const desired = page.length;
  // Count the longest possible envelope and cursor before allocating a real one.
  let used = Buffer.byteLength(
    JSON.stringify({
      ...base,
      rows: [],
      nextCursor: "0".repeat(32),
      continuationUnavailable: false,
      responseLimited: false,
    }),
  );
  let fit = 0;
  for (const entry of page) {
    const added =
      Buffer.byteLength(JSON.stringify(entry)) + (fit === 0 ? 0 : 1);
    if (used + added > responseMaxBytes) break;
    used += added;
    fit++;
  }
  page.length = fit;
  if (desired > 0 && page.length === 0) return null;
  const hasMore = offset + page.length < rows.length;
  const nextCursor = hasMore ? issue(offset + page.length) : null;
  const out = privateLibrarySearchOutput.safeParse({
    ...base,
    rows: page,
    nextCursor,
    continuationUnavailable: hasMore && nextCursor === null,
    responseLimited: page.length < desired,
  });
  return out.success ? out.data : null;
}
export function matchesLibrarySearch(
  out: z.infer<typeof privateLibrarySearchOutput>,
  q: Query,
) {
  return (
    out.kind === q.kind &&
    JSON.stringify(out.filters) === JSON.stringify(q.filters) &&
    out.sort === q.sort &&
    out.sortDirection === q.sortDirection &&
    out.pageSize === q.pageSize &&
    out.sources.length === q.sources.length &&
    out.sources.every((s, i) => s.source === q.sources[i])
  );
}
// A handle is only a bounded, short-lived position, never a source grant or a catalogue snapshot.
export function createLibrarySearchCursors(now = Date.now) {
  const handles = new Map<
    string,
    { actor: string; fingerprint: string; offset: number; expires: number }
  >();
  const purge = () => {
    const t = now();
    for (const [key, r] of handles)
      if (t >= r.expires || t < r.expires - 120000) handles.delete(key);
    return t;
  };
  return {
    read(actor: string, fingerprint: string, handle: string) {
      purge();
      const r = handles.get(handle);
      return r && r.actor === actor && r.fingerprint === fingerprint
        ? r.offset
        : null;
    },
    issue(actor: string, fingerprint: string, offset: number) {
      const t = purge();
      if (
        !count.safeParse(offset).success ||
        !Number.isSafeInteger(t) ||
        !Number.isSafeInteger(t + 120000)
      )
        return null;
      for (const [key, r] of handles)
        if (
          r.actor === actor &&
          r.fingerprint === fingerprint &&
          r.offset === offset
        )
          return key;
      if (
        handles.size >= 128 ||
        [...handles.values()].filter((r) => r.actor === actor).length >= 16
      )
        return null;
      const key = randomBytes(16).toString("hex");
      handles.set(key, { actor, fingerprint, offset, expires: t + 120000 });
      return key;
    },
  };
}
export function createPrivateLibrarySearch(
  options: Parameters<typeof createPrivateLibraryGroupRead>[0],
) {
  const read = createPrivateLibraryGroupRead(options),
    cursors = createLibrarySearchCursors();
  return async (
    actor: string,
    input: unknown,
    p: Parameters<ReturnType<typeof createPrivateLibraryGroupRead>>[2],
  ) => {
    const checked = privateLibrarySearchInput.safeParse(input);
    if (!checked.success || !scopedIds(checked.data)) return null;
    const q = checked.data;
    let fingerprint = "",
      offset = 0;
    return read(
      actor,
      q.sources,
      p,
      (observations, at) =>
        projectLibrarySearch(q, observations, at, offset, (n) =>
          cursors.issue(actor, fingerprint, n),
        ),
      true,
      q.filters.configuredCutoffId !== undefined,
      (revisions) => {
        // Bind continuation to the current source authority, including the
        // exact custom source grant revision. A stale cursor cannot even
        // start a catalogue observation after revocation/re-grant.
        fingerprint = JSON.stringify({
          ...q,
          cursor: undefined,
          sourceStamps: q.sources.map((id) => [id, revisions.get(id)]),
          ...(p.customRead
            ? {
                role: [
                  p.customRead.roleKey,
                  p.customRead.roleRevision,
                  p.customRead.assignmentRevision,
                  "channel" in p.customRead
                    ? ["mcp", p.customRead.grantDigest]
                    : [
                        "web",
                        createHash("sha256")
                          .update(p.customRead.sessionDigest)
                          .digest("hex"),
                      ],
                ],
              }
            : {}),
        });
        const position = q.cursor
          ? cursors.read(actor, fingerprint, q.cursor)
          : 0;
        if (position === null) return false;
        offset = position;
        return true;
      },
    );
  };
}
