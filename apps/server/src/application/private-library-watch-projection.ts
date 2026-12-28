import { z } from "zod";
const positive = z.int().min(1).max(2147483647),
  seasonNumber = z.int().min(0).max(10000),
  episodeNumber = z.int().min(1).max(100000);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const watchStatuses = [
  "unknown",
  "to-watch",
  "in-progress",
  "watched",
  "abandoned",
  "rewatch",
] as const;
const status = z.literal(watchStatuses);
export const watchTarget = z.union([
  z.strictObject({
    kind: z.literal(["film", "series"]),
    canonicalId: positive,
  }),
  z.strictObject({
    kind: z.literal("season"),
    canonicalId: positive,
    seasonNumber,
  }),
  z.strictObject({
    kind: z.literal("episode"),
    canonicalId: positive,
    seasonNumber,
    episodeNumber,
  }),
]);
export const watchEntry = z
  .strictObject({
    target: watchTarget,
    status,
    version: z.int().min(0).max(2147483647),
    updatedAtMs: z.int().positive().nullable(),
  })
  .refine((v) =>
    v.version === 0
      ? v.updatedAtMs === null && v.status === "unknown"
      : v.updatedAtMs !== null,
  );
export const watchReadInput = z.strictObject({ source, target: watchTarget });
export const watchWriteInput = z.strictObject({
  source,
  target: watchTarget,
  status,
  expectedVersion: z.int().min(0).max(2147483646),
  confirmedByUser: z.literal(true),
});
export const watchReadOutput = z.union([
  z.strictObject({
    state: z.literal(["visible", "saved"]),
    entry: watchEntry,
    canEdit: z.boolean(),
  }),
  z.strictObject({
    state: z.literal(["not-visible", "invalid", "unavailable", "conflict"]),
  }),
]);
const episode = z.strictObject({
  seasonNumber,
  episodeNumber,
  title: z.string().min(1).max(160).nullable(),
  fileState: z.literal(["reported", "none", "unknown"]),
});
const count = z.int().min(0).max(50000),
  page = z.int().min(1).max(2500);
const episodeFilter = z
  .strictObject({
    seasonNumber: seasonNumber.optional(),
    episodeNumber: episodeNumber.optional(),
    fileState: episode.shape.fileState.optional(),
  })
  .refine((f) => f.episodeNumber === undefined || f.seasonNumber !== undefined);
export const watchSeriesInput = z.strictObject({
  source,
  canonicalId: positive,
  includeSpecials: z.boolean().default(false),
  page: page.default(1),
  episodeFilter: episodeFilter.optional(),
});
const row = episode
  .extend({ status, declared: z.boolean() })
  .refine((v) => v.declared || v.status === "unknown");
const ordered = (a: z.infer<typeof episode>, b: z.infer<typeof episode>) =>
  a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber;
const matchesEpisode = (
  e: z.infer<typeof episode>,
  f?: z.infer<typeof episodeFilter>,
) =>
  !f ||
  ((f.seasonNumber === undefined || e.seasonNumber === f.seasonNumber) &&
    (f.episodeNumber === undefined || e.episodeNumber === f.episodeNumber) &&
    (f.fileState === undefined || e.fileState === f.fileState));
const eligible = (r: z.infer<typeof row>) =>
  ["unknown", "to-watch", "in-progress"].includes(r.status);
export const watchSeriesOutput = z
  .strictObject({
    source,
    canonicalId: positive,
    includeSpecials: z.boolean(),
    episodeFilter: episodeFilter.optional(),
    fileCoverage: z
      .strictObject({ reported: count, none: count, unknown: count })
      .optional(),
    page,
    observedAt: z.iso.datetime(),
    basis: z.literal(
      "observed-source-episode-catalogue-independent-declarations",
    ),
    total: count,
    nextPage: page.nullable(),
    coverage: z.strictObject({
      unknown: count,
      toWatch: count,
      inProgress: count,
      watched: count,
      abandoned: count,
      rewatch: count,
      explicit: count,
    }),
    seriesStatus: status,
    next: row.nullable(),
    rows: z.array(row).max(20),
  })
  .refine(
    (v) =>
      v.total ===
        v.coverage.unknown +
          v.coverage.toWatch +
          v.coverage.inProgress +
          v.coverage.watched +
          v.coverage.abandoned +
          v.coverage.rewatch &&
      v.coverage.explicit <= v.total &&
      (!v.episodeFilter || v.fileCoverage !== undefined) &&
      (!v.fileCoverage ||
        v.fileCoverage.reported +
          v.fileCoverage.none +
          v.fileCoverage.unknown ===
          v.total) &&
      v.rows.length ===
        Math.max(0, Math.min(20, v.total - (v.page - 1) * 20)) &&
      v.nextPage === (v.page * 20 < v.total ? v.page + 1 : null) &&
      v.rows.every(
        (r, i) =>
          (v.includeSpecials || r.seasonNumber !== 0) &&
          matchesEpisode(r, v.episodeFilter) &&
          (i === 0 || ordered(v.rows[i - 1]!, r) < 0),
      ) &&
      (!v.next ||
        (eligible(v.next) &&
          matchesEpisode(v.next, v.episodeFilter) &&
          (v.includeSpecials || v.next.seasonNumber !== 0))) &&
      (v.page !== 1 ||
        !v.rows.some(eligible) ||
        JSON.stringify(v.rows.find(eligible)) === JSON.stringify(v.next)) &&
      (v.coverage.unknown + v.coverage.toWatch + v.coverage.inProgress === 0
        ? v.next === null
        : v.next !== null),
  );
/** Separate exact episode catalogue observation from explicit account-owned
 * status. A series/season declaration never cascades; unknown does not assert
 * actual unwatched state. Next is first episode not declared watched,
 * abandoned or rewatch; presence is independent. */
export function projectWatchSeries(
  q: z.infer<typeof watchSeriesInput>,
  rawEpisodes: unknown,
  rawEntries: unknown,
  observedAt: string,
) {
  if (q.episodeFilter?.seasonNumber === 0 && !q.includeSpecials) return null;
  const eps = z.array(episode).max(50000).safeParse(rawEpisodes),
    entries = z.array(watchEntry).max(50000).safeParse(rawEntries);
  if (!eps.success || !entries.success) return null;
  const declared = new Map<string, z.infer<typeof watchEntry>>();
  const key = (season: number, ep: number) => season + ":" + ep;
  let seriesStatus: z.infer<typeof status> = "unknown",
    seriesDeclared = false;
  const seasons = new Set<number>();
  for (const entry of entries.data) {
    const t = entry.target;
    if (
      t.canonicalId !== q.canonicalId ||
      t.kind === "film" ||
      entry.version < 1
    )
      return null;
    if (t.kind === "series") {
      if (seriesDeclared) return null;
      seriesDeclared = true;
      seriesStatus = entry.status;
    }
    if (t.kind === "season") {
      if (seasons.has(t.seasonNumber)) return null;
      seasons.add(t.seasonNumber);
    }
    if (t.kind === "episode") {
      const k = key(t.seasonNumber, t.episodeNumber);
      if (declared.has(k)) return null;
      declared.set(k, entry);
    }
  }
  const seen = new Set<string>(),
    coverage = {
      unknown: 0,
      toWatch: 0,
      inProgress: 0,
      watched: 0,
      abandoned: 0,
      rewatch: 0,
      explicit: 0,
    },
    rows: z.infer<typeof row>[] = [],
    fileCoverage = { reported: 0, none: 0, unknown: 0 };
  for (const e of eps.data) {
    const k = key(e.seasonNumber, e.episodeNumber);
    if (seen.has(k)) return null;
    seen.add(k);
    if (!q.includeSpecials && e.seasonNumber === 0) continue;
    if (!matchesEpisode(e, q.episodeFilter)) continue;
    fileCoverage[e.fileState]++;
    const d = declared.get(k),
      s = d?.status ?? "unknown";
    if (d) coverage.explicit++;
    switch (s) {
      case "unknown":
        coverage.unknown++;
        break;
      case "to-watch":
        coverage.toWatch++;
        break;
      case "in-progress":
        coverage.inProgress++;
        break;
      case "watched":
        coverage.watched++;
        break;
      case "abandoned":
        coverage.abandoned++;
        break;
      case "rewatch":
        coverage.rewatch++;
        break;
    }
    rows.push({ ...e, status: s, declared: !!d });
  }
  rows.sort(
    (a, b) =>
      a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber,
  );
  const projected = watchSeriesOutput.safeParse({
    ...q,
    observedAt,
    basis: "observed-source-episode-catalogue-independent-declarations",
    total: rows.length,
    nextPage: q.page * 20 < rows.length ? q.page + 1 : null,
    coverage,
    fileCoverage,
    seriesStatus,
    next:
      rows.find((r) =>
        ["unknown", "to-watch", "in-progress"].includes(r.status),
      ) ?? null,
    rows: rows.slice((q.page - 1) * 20, q.page * 20),
  });
  return projected.success ? projected.data : null;
}
