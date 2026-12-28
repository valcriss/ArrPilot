import { randomBytes } from "node:crypto";
import { z } from "zod";
import { libraryGenreKeys } from "./private-library-metadata.js";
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
  })
  .refine(
    (f) =>
      (f.yearFrom === undefined ||
        f.yearTo === undefined ||
        f.yearFrom <= f.yearTo) &&
      (f.addedFrom === undefined ||
        f.addedTo === undefined ||
        f.addedFrom <= f.addedTo) &&
      (f.minDeclaredBytes === undefined ||
        f.maxDeclaredBytes === undefined ||
        f.minDeclaredBytes <= f.maxDeclaredBytes),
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
type Query = z.infer<typeof privateLibrarySearchInput>;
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
  monitored: z.boolean(),
  fileState,
  resolution: resolution.nullable(),
  declaredBytes: bytes.nullable(),
  declaredEpisodeFiles: z.int().min(0).max(2147483647).nullable(),
  addedAt: z.iso.datetime().nullable(),
  genres: z.array(genre).max(libraryGenreKeys.length).nullable(),
  rating: rating.nullable(),
  seriesStatus: z.literal(["ended", "continuing"]).nullable(),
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
      observed.length > 0 &&
      new Set(v.sources.map((s) => s.source)).size === v.sources.length &&
      v.partial ===
        (observed.length !== v.sources.length ||
          observed.some((s) => s.unknownFilter > 0)) &&
      v.total === observed.reduce((n, s) => n + s.matched, 0) &&
      v.rows.length === Math.max(0, Math.min(v.pageSize, v.total - v.offset)) &&
      (v.offset + v.pageSize < v.total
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
          criterion(r, v.filters) === true &&
          (i === 0 || compare(v.rows[i - 1]!, r, q) < 0),
      )
    );
  });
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
  const hasMore = offset + q.pageSize < rows.length,
    nextCursor = hasMore ? issue(offset + q.pageSize) : null;
  const out = privateLibrarySearchOutput.safeParse({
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
    nextCursor,
    continuationUnavailable: hasMore && nextCursor === null,
    physicalFileEvidence: "not-checked",
    rows: rows.slice(offset, offset + q.pageSize),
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
    if (!checked.success) return null;
    const q = checked.data,
      fingerprint = JSON.stringify({ ...q, cursor: undefined });
    const offset = q.cursor ? cursors.read(actor, fingerprint, q.cursor) : 0;
    if (offset === null) return null;
    return read(
      actor,
      q.sources,
      p,
      (observations, at) =>
        projectLibrarySearch(q, observations, at, offset, (n) =>
          cursors.issue(actor, fingerprint, n),
        ),
      true,
    );
  };
}
