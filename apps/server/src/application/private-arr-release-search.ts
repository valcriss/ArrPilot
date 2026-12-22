import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  privateCurrentFile,
  type PrivateCurrentFile,
} from "./private-arr-current-file.js";
import {
  isolatedReleaseLookup,
  isolatedReleaseTarget,
  isolatedReleaseRow,
  projectIsolatedArrReleases,
  type IsolatedReleaseLookup,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";

const id = z.int().positive().max(2_147_483_647);
const position = z.int().min(0).max(2_147_483_647);
const count = z.int().min(0).max(120);
export const privateReleaseSearchTimeoutMs = 90_000;
export const maxPrivateReleaseBytes = 1024 * 1024;
export const privateReleaseFilter = z.enum([
  "compatible",
  "all",
  "rejected",
  "pack",
]);
const rankPair = z
  .tuple([count.min(1), count.min(1)])
  .refine(([a, b]) => a !== b);
export const privateReleaseSearchInput = z
  .strictObject({
    source: z
      .string()
      .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
    target: isolatedReleaseLookup,
    page: z.int().min(1).max(120).default(1),
    pageSize: z.int().min(1).max(30).default(10),
    filter: privateReleaseFilter.default("compatible"),
    sessionId: z.uuidv4().optional(),
    compareRanks: rankPair.optional(),
    compareFileRank: count.min(1).optional(),
  })
  .refine(
    (value) =>
      (value.compareRanks === undefined ||
        value.compareFileRank === undefined) &&
      (value.sessionId !== undefined ||
        (value.page === 1 &&
          value.compareRanks === undefined &&
          value.compareFileRank === undefined)),
  );
export type PrivateReleaseSearchInput = z.infer<
  typeof privateReleaseSearchInput
>;
const safeText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (value) =>
        !Array.from(value).some((ch) => {
          const code = ch.charCodeAt(0);
          return code < 32 || code === 127 || "<>/\\".includes(ch);
        }) && !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(value),
    );
const resolution = z.literal([480, 576, 720, 1080, 2160]);
// Exact, static messages from the pinned Arr decision specifications. Dynamic
// reasons can include paths, names and credentials; only count those.
const knownRejection = z.enum([
  "Has same torrent hash as a grabbed and imported release",
  "Has same release name as a grabbed and imported release",
  "Release is blocklisted",
  "Full season release rejected. All episodes haven't aired yet.",
  "Multi-season releases are not supported",
  "Sample",
  "Usenet is not enabled for this series",
  "Torrent is not enabled for this series",
  "Usenet is not enabled for this movie",
  "Torrent is not enabled for this movie",
  "Existing file and the Quality profile does not allow upgrades",
  "Raw Bluray/DVD release",
  "Raw DVD release",
  "Raw Bluray release",
]);
const metadata = z.object({
  title: safeText(300).nullable().catch(null),
  indexer: safeText(120).nullable().catch(null),
  protocol: z.enum(["torrent", "usenet"]).nullable().catch(null),
  age: z.int().nonnegative().max(2_147_483_647).nullable().catch(null),
  publishDate: z.iso.datetime({ offset: true }).nullable().catch(null),
  releaseGroup: safeText(120).nullable().catch(null),
  languages: z
    .array(
      z.object({
        id: z.int().nonnegative().max(2_147_483_647),
        name: safeText(80),
      }),
    )
    .max(32)
    .nullable()
    .catch(null),
  quality: z
    .object({
      quality: z.object({
        name: safeText(120).nullable().catch(null),
        resolution: resolution.nullable().catch(null),
        source: safeText(80).nullable().catch(null),
      }),
    })
    .nullable()
    .catch(null),
  customFormats: z
    .array(z.object({ name: safeText(120) }))
    .max(32)
    .nullable()
    .catch(null),
  mappedEpisodeNumbers: z.array(id).max(120).nullable().catch(null),
  fullSeason: z.boolean().nullable().catch(null),
  rejections: z.array(z.unknown()).max(32).nullable().catch(null),
});
const row = isolatedReleaseRow
  .extend({
    title: safeText(300).nullable(),
    indexer: safeText(120).nullable(),
    protocol: z.enum(["torrent", "usenet"]).nullable(),
    ageDays: z.int().nonnegative().max(2_147_483_647).nullable(),
    qualityName: safeText(120).nullable(),
    qualitySource: safeText(80).nullable().optional(),
    publishedAt: z.iso.datetime().nullable().optional(),
    releaseGroup: safeText(120).nullable().optional(),
    languageNames: z.array(safeText(80)).max(32).nullable().optional(),
    knownRejections: z.array(knownRejection).max(32).nullable().optional(),
    reportedResolution: resolution.nullable(),
    customFormatNames: z.array(safeText(120)).max(32).nullable(),
    mappedEpisodeNumbers: z.array(id).max(120).nullable(),
    fullSeason: z.boolean().nullable(),
  })
  .refine(
    (value) =>
      value.knownRejections == null ||
      (value.rejectionCount !== null &&
        value.knownRejections.length <= value.rejectionCount),
  );
type Row = z.infer<typeof row>;
const signed = z.int().nullable();
const comparison = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable"), ranks: rankPair }),
  z.strictObject({
    status: z.literal("observed"),
    ranks: rankPair,
    first: row,
    second: row,
    difference: z.strictObject({
      sizeBytes: signed,
      customFormatScore: signed,
      resolution: signed,
    }),
  }),
]);
type Comparison = z.infer<typeof comparison>;
function difference(first: Row, second: Row) {
  function delta(a: number | null, b: number | null) {
    return a === null || b === null || !Number.isSafeInteger(b - a)
      ? null
      : b - a;
  }
  return {
    sizeBytes: delta(first.sizeBytes, second.sizeBytes),
    customFormatScore: delta(first.customFormatScore, second.customFormatScore),
    resolution: delta(first.reportedResolution, second.reportedResolution),
  };
}
function compare(rows: Row[], ranks: z.infer<typeof rankPair>): Comparison {
  const first = rows.find((r) => r.rank === ranks[0]),
    second = rows.find((r) => r.rank === ranks[1]);
  return first && second
    ? {
        status: "observed",
        ranks,
        first,
        second,
        difference: difference(first, second),
      }
    : { status: "unavailable", ranks };
}
function rowMatchesTarget(r: Row, target: IsolatedReleaseTarget) {
  return target.kind === "film"
    ? r.scope === "film" &&
        r.mappedEpisodeNumbers === null &&
        r.fullSeason === null
    : r.scope !== "film" &&
        r.mappedEpisodeNumbers?.includes(target.episodeNumber) === true &&
        new Set(r.mappedEpisodeNumbers).size ===
          r.mappedEpisodeNumbers.length &&
        r.fullSeason !== null &&
        r.scope ===
          (r.fullSeason || r.mappedEpisodeNumbers.length > 1
            ? "pack"
            : "episode");
}
function coherentComparison(
  value: Comparison | undefined,
  target: IsolatedReleaseTarget,
  processed: number,
  visible: Row[],
) {
  if (value === undefined || value.status === "unavailable") return true;
  if (
    value.first.rank !== value.ranks[0] ||
    value.second.rank !== value.ranks[1] ||
    value.first.rank > processed ||
    value.second.rank > processed ||
    !rowMatchesTarget(value.first, target) ||
    !rowMatchesTarget(value.second, target)
  )
    return false;
  const expected = difference(value.first, value.second);
  return (
    Object.keys(expected).every(
      (key) =>
        expected[key as keyof typeof expected] ===
        value.difference[key as keyof typeof expected],
    ) &&
    [value.first, value.second].every((r) => {
      const shown = visible.find((v) => v.rank === r.rank);
      return shown === undefined || JSON.stringify(shown) === JSON.stringify(r);
    })
  );
}

const fileDifference = z.strictObject({
  sizeBytes: signed,
  customFormatScore: signed,
  resolution: signed,
  languagesOnlyInCandidate: z.array(safeText(80)).max(32).nullable(),
  languagesOnlyInFile: z.array(safeText(80)).max(32).nullable(),
});
const fileComparison = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("rank-unavailable"), rank: count.min(1) }),
  z.strictObject({
    status: z.enum([
      "pack",
      "shared-file",
      "no-file",
      "ambiguous",
      "changed",
      "unavailable",
    ]),
    rank: count.min(1),
    candidate: row,
  }),
  z.strictObject({
    status: z.literal("observed"),
    rank: count.min(1),
    candidate: row,
    file: privateCurrentFile,
    observedAt: z.iso.datetime(),
    difference: fileDifference,
  }),
]);
export type PrivateFileComparison = z.infer<typeof fileComparison>;
export type PrivateReleaseRow = Row;
export function compareCurrentFile(
  candidate: Row,
  file: PrivateCurrentFile,
  observedAt: string,
): PrivateFileComparison {
  const values = difference(
    {
      ...candidate,
      sizeBytes: file.sizeBytes,
      customFormatScore: file.customFormatScore,
      reportedResolution: file.reportedResolution,
    },
    candidate,
  );
  const a = candidate.languageNames ?? null,
    b = file.languageNames;
  return {
    status: "observed",
    rank: candidate.rank,
    candidate,
    file,
    observedAt,
    difference: {
      ...values,
      languagesOnlyInCandidate:
        a === null || b === null ? null : a.filter((name) => !b.includes(name)),
      languagesOnlyInFile:
        a === null || b === null ? null : b.filter((name) => !a.includes(name)),
    },
  };
}
function coherentFileComparison(
  c: PrivateFileComparison | undefined,
  target: IsolatedReleaseTarget,
  processed: number,
  visible: Row[],
) {
  if (c === undefined || c.status === "rank-unavailable") return true;
  if (
    c.rank !== c.candidate.rank ||
    c.rank > processed ||
    !rowMatchesTarget(c.candidate, target)
  )
    return false;
  const shown = visible.find((row) => row.rank === c.rank);
  if (shown && JSON.stringify(shown) !== JSON.stringify(c.candidate))
    return false;
  if (c.status === "pack") return c.candidate.scope === "pack";
  if (c.candidate.scope === "pack") return false;
  if (c.status === "shared-file" && target.kind !== "episode") return false;
  if (c.status !== "observed") return true;
  const expected = compareCurrentFile(c.candidate, c.file, c.observedAt);
  return (
    expected.status === "observed" &&
    JSON.stringify(expected.difference) === JSON.stringify(c.difference)
  );
}

export const privateReleaseObservation = z.strictObject({
  status: z.enum(["empty", "observed", "partial"]),
  rows: z.array(row).max(120),
  omitted: count,
  truncated: z.boolean(),
  nativeRows: z.int().min(0).max(1_048_576),
});
export type PrivateReleaseObservation = z.infer<
  typeof privateReleaseObservation
>;
function accepts(row: Row, filter: z.infer<typeof privateReleaseFilter>) {
  switch (filter) {
    case "all":
      return true;
    case "compatible":
      return row.scope !== "pack" && row.decision === "approved";
    case "rejected":
      return row.decision === "rejected" || row.decision === "temporary";
    case "pack":
      return row.scope === "pack";
  }
}
const unavailable = { status: "unavailable" } as const;
export const privateReleasePageOutput = z
  .discriminatedUnion("status", [
    z.strictObject({ status: z.literal("unavailable") }),
    z.strictObject({ status: z.literal("busy") }),
    z.strictObject({
      status: z.enum(["empty", "observed", "partial"]),
      source: privateReleaseSearchInput.shape.source,
      target: isolatedReleaseTarget,
      sessionId: z.uuidv4(),
      observedAt: z.iso.datetime(),
      feedHealth: z.literal("unverified"),
      filter: privateReleaseFilter,
      page: z.int().min(1).max(120),
      pageSize: z.int().min(1).max(30),
      nextPage: z.int().min(2).max(120).nullable(),
      total: count,
      compatible: count,
      rejected: count,
      packs: count,
      observedRows: count,
      omitted: count,
      truncated: z.boolean(),
      nativeRows: z.int().min(0).max(1_048_576),
      rows: z.array(row).max(30),
      comparison: comparison.optional(),
      fileComparison: fileComparison.optional(),
    }),
  ])
  .refine((value) => {
    if (value.status === "busy" || value.status === "unavailable") return true;
    const {
      rows,
      target,
      page,
      pageSize,
      total,
      observedRows,
      omitted,
      nativeRows,
      truncated,
      compatible,
      packs,
      rejected,
      filter,
    } = value;
    const processed = Math.min(nativeRows, 120);
    return (
      truncated === nativeRows > 120 &&
      observedRows + omitted === processed &&
      compatible <= observedRows &&
      rejected <= observedRows &&
      packs <= observedRows &&
      compatible + rejected <= observedRows &&
      compatible + packs <= observedRows &&
      value.status ===
        (nativeRows === 0
          ? "empty"
          : truncated || omitted > 0
            ? "partial"
            : "observed") &&
      value.total ===
        (filter === "all"
          ? observedRows
          : filter === "compatible"
            ? compatible
            : filter === "rejected"
              ? rejected
              : packs) &&
      rows.length ===
        Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize)) &&
      value.nextPage === (page * pageSize < total ? page + 1 : null) &&
      rows.every(
        (r, i) =>
          accepts(r, filter) &&
          r.rank <= processed &&
          (i === 0 || rows[i - 1]!.rank < r.rank) &&
          rowMatchesTarget(r, target),
      ) &&
      coherentComparison(value.comparison, target, processed, rows) &&
      coherentFileComparison(value.fileComparison, target, processed, rows) &&
      !(value.comparison && value.fileComparison)
    );
  });
export type PrivateReleasePageOutput = z.infer<typeof privateReleasePageOutput>;

/** Resolve exact observed coordinates before issuing the interactive GET. No
 * string lookup, inferred media, or arbitrary path. */
export function resolvePrivateReleaseTarget(
  kind: "Sonarr" | "Radarr",
  lookup: IsolatedReleaseLookup,
  raw: unknown,
): IsolatedReleaseTarget | null {
  if (kind === "Radarr" && lookup.kind === "film") {
    const parsed = z.object({ id, tmdbId: id }).safeParse(raw);
    if (
      !parsed.success ||
      parsed.data.id !== lookup.movieId ||
      (lookup.tmdbId !== undefined && lookup.tmdbId !== parsed.data.tmdbId)
    )
      return null;
    return {
      kind: "film",
      movieId: parsed.data.id,
      tmdbId: parsed.data.tmdbId,
    };
  }
  if (
    kind !== "Sonarr" ||
    lookup.kind !== "episode" ||
    !Array.isArray(raw) ||
    raw.length > 1500
  )
    return null;
  const parsed = z
    .array(
      z.object({
        id,
        seriesId: id,
        seasonNumber: position,
        episodeNumber: position,
      }),
    )
    .safeParse(raw);
  if (!parsed.success) return null;
  const ids = new Set<number>(),
    positions = new Set<string>();
  let found: IsolatedReleaseTarget | null = null;
  for (const entry of parsed.data) {
    const key = entry.seasonNumber + ":" + entry.episodeNumber;
    if (
      entry.seriesId !== lookup.seriesId ||
      ids.has(entry.id) ||
      positions.has(key)
    )
      return null;
    ids.add(entry.id);
    positions.add(key);
    if (
      entry.seasonNumber === lookup.seasonNumber &&
      entry.episodeNumber === lookup.episodeNumber
    ) {
      if (lookup.episodeId !== undefined && lookup.episodeId !== entry.id)
        return null;
      found = {
        kind: "episode",
        episodeId: entry.id,
        seriesId: entry.seriesId,
        seasonNumber: entry.seasonNumber,
        episodeNumber: entry.episodeNumber,
      };
    }
  }
  return found;
}

/** Keep native row order and decisions; labels are allowlisted text only.
 * No URLs, GUIDs, raw reasons, credentials, or selection/grab capabilities. */
export function projectPrivateReleaseObservation(
  target: IsolatedReleaseTarget,
  raw: unknown,
): PrivateReleaseObservation | null {
  if (!Array.isArray(raw) || raw.length > 1_048_576) return null;
  const bounded = raw.slice(0, 120),
    projected = projectIsolatedArrReleases(target, bounded);
  if (!projected) return null;
  const rows: Row[] = [];
  let omitted = projected.omitted;
  for (const entry of projected.rows) {
    const data = metadata.safeParse(bounded[entry.rank - 1]);
    if (!data.success) {
      omitted++;
      continue;
    }
    const m = data.data;
    if (
      target.kind === "episode" &&
      (!m.mappedEpisodeNumbers ||
        new Set(m.mappedEpisodeNumbers).size !==
          m.mappedEpisodeNumbers.length ||
        !m.mappedEpisodeNumbers.includes(target.episodeNumber) ||
        m.fullSeason === null)
    ) {
      omitted++;
      continue;
    }
    rows.push({
      ...entry,
      title: m.title,
      indexer: m.indexer,
      protocol: m.protocol,
      ageDays: m.age,
      qualityName: m.quality?.quality.name ?? null,
      qualitySource: m.quality?.quality.source ?? null,
      publishedAt:
        m.publishDate &&
        Number.isFinite(Date.parse(m.publishDate)) &&
        new Date(m.publishDate).getUTCFullYear() >= 1970
          ? new Date(m.publishDate).toISOString()
          : null,
      releaseGroup: m.releaseGroup,
      knownRejections:
        m.rejections === null
          ? null
          : m.rejections.flatMap((reason) => {
              const parsed = knownRejection.safeParse(reason);
              return parsed.success ? [parsed.data] : [];
            }),
      languageNames:
        m.languages === null
          ? null
          : [...new Set(m.languages.map((lang) => lang.name))],
      reportedResolution: m.quality?.quality.resolution ?? null,
      customFormatNames: m.customFormats?.map((f) => f.name) ?? null,
      mappedEpisodeNumbers:
        target.kind === "episode" ? m.mappedEpisodeNumbers : null,
      fullSeason: target.kind === "episode" ? m.fullSeason : null,
    });
  }
  const truncated = raw.length > 120;
  return {
    status:
      raw.length === 0
        ? "empty"
        : truncated || omitted > 0
          ? "partial"
          : "observed",
    rows,
    omitted,
    truncated,
    nativeRows: raw.length,
  };
}
export function matchesReleaseLookup(
  target: IsolatedReleaseTarget,
  lookup: IsolatedReleaseLookup,
) {
  return target.kind === "film"
    ? lookup.kind === "film" &&
        target.movieId === lookup.movieId &&
        (lookup.tmdbId === undefined || target.tmdbId === lookup.tmdbId)
    : lookup.kind === "episode" &&
        target.seriesId === lookup.seriesId &&
        target.seasonNumber === lookup.seasonNumber &&
        target.episodeNumber === lookup.episodeNumber &&
        (lookup.episodeId === undefined ||
          target.episodeId === lookup.episodeId);
}
export function matchesPrivateReleasePage(
  value: PrivateReleasePageOutput,
  input: PrivateReleaseSearchInput,
) {
  return (
    value.status === "unavailable" ||
    value.status === "busy" ||
    (value.source === input.source &&
      matchesReleaseLookup(value.target, input.target) &&
      value.page === input.page &&
      value.pageSize === input.pageSize &&
      value.filter === input.filter &&
      (input.compareRanks === undefined
        ? value.comparison === undefined
        : value.comparison?.ranks[0] === input.compareRanks[0] &&
          value.comparison.ranks[1] === input.compareRanks[1]) &&
      (input.compareFileRank === undefined
        ? value.fileComparison === undefined
        : value.fileComparison?.rank === input.compareFileRank) &&
      (input.sessionId === undefined || value.sessionId === input.sessionId))
  );
}
type Entry = {
  actor: string;
  scope: string;
  source: string;
  revision: string;
  target: IsolatedReleaseTarget;
  observedAt: string;
  expires: number;
  observation: PrivateReleaseObservation;
};
const activeActors = new Map<string, number>(),
  activeSources = new Map<string, number>();
/** Runtime-local quota. An already returned page is not a new search. */
export function acquirePrivateReleaseSearch(actor: string, source: string) {
  const a = activeActors.get(actor) ?? 0,
    s = activeSources.get(source) ?? 0;
  if (a >= 2 || s >= 3) return null;
  activeActors.set(actor, a + 1);
  activeSources.set(source, s + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    for (const [map, key] of [
      [activeActors, actor],
      [activeSources, source],
    ] as const) {
      const n = (map.get(key) ?? 1) - 1;
      if (n === 0) map.delete(key);
      else map.set(key, n);
    }
  };
}
/** Redacted, revocable viewing session only, never a release selection token. */
export function createPrivateReleasePages(
  clock: () => number = () => performance.now(),
) {
  const entries = new Map<string, Entry>();
  const sweep = () => {
    const now = clock();
    for (const [id, entry] of entries)
      if (entry.expires <= now) entries.delete(id);
  };
  function view(
    sessionId: string,
    e: Entry,
    input: PrivateReleaseSearchInput,
  ): PrivateReleasePageOutput {
    const { rows, status, omitted, truncated, nativeRows } = e.observation,
      filtered = rows.filter((r) => accepts(r, input.filter)),
      start = (input.page - 1) * input.pageSize;
    return {
      status,
      source: e.source,
      target: e.target,
      observedAt: e.observedAt,
      feedHealth: "unverified",
      sessionId,
      filter: input.filter,
      page: input.page,
      pageSize: input.pageSize,
      nextPage:
        start + input.pageSize < filtered.length ? input.page + 1 : null,
      total: filtered.length,
      compatible: rows.filter((r) => accepts(r, "compatible")).length,
      rejected: rows.filter((r) => accepts(r, "rejected")).length,
      packs: rows.filter((r) => accepts(r, "pack")).length,
      observedRows: rows.length,
      omitted,
      truncated,
      nativeRows,
      rows: filtered.slice(start, start + input.pageSize),
      ...(input.compareRanks === undefined
        ? {}
        : { comparison: compare(rows, input.compareRanks) }),
    };
  }
  function find(
    input: PrivateReleaseSearchInput,
    actor: string,
    scope: string,
    revision: string,
  ) {
    sweep();
    if (input.sessionId === undefined) return null;
    const e = entries.get(input.sessionId);
    return e &&
      e.actor === actor &&
      e.scope === scope &&
      e.source === input.source &&
      e.revision === revision &&
      matchesReleaseLookup(e.target, input.target)
      ? e
      : null;
  }
  return {
    read(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
    ): PrivateReleasePageOutput {
      const e = find(input, actor, scope, revision);
      return e && input.sessionId !== undefined
        ? view(input.sessionId, e, input)
        : unavailable;
    },
    readFileCandidate(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
    ) {
      const e = find(input, actor, scope, revision);
      if (
        !e ||
        input.sessionId === undefined ||
        input.compareFileRank === undefined
      )
        return null;
      return {
        page: view(input.sessionId, e, input),
        target: e.target,
        candidate: e.observation.rows.find(
          (r) => r.rank === input.compareFileRank,
        ),
      };
    },
    save(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
      target: IsolatedReleaseTarget,
      result: PrivateReleaseObservation,
    ): PrivateReleasePageOutput {
      sweep();
      const owned = [...entries].filter(([, e]) => e.actor === actor);
      if (owned.length >= 6 && owned[0]) entries.delete(owned[0][0]);
      if (entries.size >= 64) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      const sessionId = randomUUID(),
        e = {
          actor,
          scope,
          source: input.source,
          revision,
          target,
          observedAt: new Date().toISOString(),
          expires: clock() + 15 * 60_000,
          observation: result,
        };
      entries.set(sessionId, e);
      return view(sessionId, e, input);
    },
  };
}
