import {
  libraryGenreKeys,
  libraryRuntime,
  librarySeriesStructure,
  libraryTagIds,
  libraryProfileId,
  libraryPersonName,
  libraryCastNames,
  type LibraryRowMetadata,
} from "./private-library-metadata.js";
import { z } from "zod";
import {
  libraryFileMetadata,
  libraryFileQualityMetadata,
} from "./private-library-file-metadata.js";
import { createPrivateRead } from "./private-arr-draft-inspection.js";
import {
  createVerifiedArrStatus,
  createVerifiedPrivateWebCatalogue,
  createVerifiedRadarrStreamProbe,
  createVerifiedPrivateQualityProfileReader,
} from "./verified-arr-status.js";
import {
  privateLibraryStatistics,
  projectPrivateLibraryStatistics,
} from "./private-library-statistics.js";
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const count = z.int().min(0).max(20000),
  page = z.int().min(1).max(1000),
  canonical = z.int().min(1).max(2147483647);
const kind = z.literal(["film", "series"]),
  files = z.strictObject({ reported: count, none: count, unknown: count }),
  monitoring = z.strictObject({ monitored: count, unmonitored: count });
const resolution = z.literal([480, 576, 720, 1080, 2160]);
const nativeGenres = z
  .array(z.enum(libraryGenreKeys))
  .max(libraryGenreKeys.length);
const nativeRating = z.strictObject({
  provider: z.literal(["tmdb", "sonarr-reported"]),
  tenths: z.int().min(0).max(100),
});
const nativeAddedAt = z.iso.datetime();
export const privateLibraryOverviewInput = z.strictObject({
  sources: z
    .array(source)
    .min(1)
    .max(2)
    .refine((a) => new Set(a).size === a.length),
  page: page.default(1),
  filterKind: z.literal(["all", "film", "series"]).default("all"),
  duplicatesOnly: z.boolean().default(false),
});
const perSource = z.strictObject({
  source,
  kind: z.literal(["radarr", "sonarr"]),
  state: z.literal("observed"),
  observedAt: z.iso.datetime(),
  copies: count,
  unknownIdentityCopies: count,
  statistics: privateLibraryStatistics,
});
const unavailableSource = z.strictObject({
  source,
  state: z.literal("unavailable"),
});
const sourceEntry = z.discriminatedUnion("state", [
  perSource,
  unavailableSource,
]);
const copy = z
  .strictObject({
    source,
    copyCount: count.min(1),
    titleVariants: z.array(z.string().min(1).max(160)).min(1).max(3),
    otherTitleVariants: count,
    files,
    monitoring,
    resolutions: z.array(resolution).max(5),
  })
  .refine(
    (v) =>
      v.copyCount === v.files.reported + v.files.none + v.files.unknown &&
      v.copyCount === v.monitoring.monitored + v.monitoring.unmonitored &&
      new Set(v.titleVariants).size === v.titleVariants.length &&
      new Set(v.resolutions).size === v.resolutions.length &&
      v.titleVariants.length + v.otherTitleVariants <= v.copyCount,
  );
const group = z
  .strictObject({
    kind,
    canonicalId: canonical,
    copyCount: count.min(1),
    sourceCount: z.int().min(1).max(2),
    copies: z.array(copy).min(1).max(2),
  })
  .refine(
    (v) =>
      v.copies.length === v.sourceCount &&
      v.copyCount === v.copies.reduce((sum, c) => sum + c.copyCount, 0) &&
      new Set(v.copies.map((c) => c.source)).size === v.sourceCount,
  );
export const privateLibraryOverviewOutput = z
  .strictObject({
    basis: z.literal(
      "selected-source-catalogues-known-external-identities-only",
    ),
    observedAt: z.iso.datetime(),
    sources: z.array(sourceEntry).min(1).max(2),
    partial: z.boolean(),
    observedSources: z.int().min(1).max(2),
    observedCopies: count,
    knownIdentityCopies: count,
    unknownIdentityCopies: count,
    knownDistinctWorks: count,
    multiSourceDuplicateWorks: count,
    multiSourceDuplicateCopies: count,
    physicalStorageTotal: z.null(),
    page,
    filterKind: privateLibraryOverviewInput.shape.filterKind.unwrap(),
    duplicatesOnly: z.boolean(),
    total: count,
    nextPage: page.nullable(),
    rows: z.array(group).max(20),
  })
  .refine((v) => {
    const good = v.sources.filter((s) => s.state === "observed");
    return (
      new Set(v.sources.map((s) => s.source)).size === v.sources.length &&
      good.length === v.observedSources &&
      v.partial === (good.length !== v.sources.length) &&
      v.observedCopies === good.reduce((a, b) => a + b.copies, 0) &&
      v.unknownIdentityCopies ===
        good.reduce((a, b) => a + b.unknownIdentityCopies, 0) &&
      v.knownIdentityCopies + v.unknownIdentityCopies === v.observedCopies &&
      v.knownDistinctWorks <= v.knownIdentityCopies &&
      v.multiSourceDuplicateWorks <= v.knownDistinctWorks &&
      v.multiSourceDuplicateCopies >= 2 * v.multiSourceDuplicateWorks &&
      v.multiSourceDuplicateCopies <= v.knownIdentityCopies &&
      v.total <=
        (v.duplicatesOnly
          ? v.multiSourceDuplicateWorks
          : v.knownDistinctWorks) &&
      v.rows.length ===
        Math.max(0, Math.min(20, v.total - (v.page - 1) * 20)) &&
      v.nextPage === (v.page * 20 < v.total ? v.page + 1 : null) &&
      good.every(
        (s) =>
          s.statistics.source === s.source &&
          s.statistics.kind === s.kind &&
          s.statistics.titles === s.copies &&
          s.statistics.observedAt === s.observedAt &&
          s.unknownIdentityCopies <= s.copies,
      ) &&
      v.rows.every(
        (r) =>
          (v.filterKind === "all" || r.kind === v.filterKind) &&
          (!v.duplicatesOnly || r.sourceCount > 1) &&
          r.copies.every((c) =>
            good.some(
              (s) =>
                s.source === c.source &&
                s.kind === (r.kind === "film" ? "radarr" : "sonarr"),
            ),
          ),
      ) &&
      new Set(v.rows.map((r) => r.kind + ":" + r.canonicalId)).size ===
        v.rows.length
    );
  });
const compact = z.strictObject({
  title: z.string().min(1).max(160),
  canonicalId: canonical.nullable(),
  monitored: z.boolean(),
  fileState: z.literal(["reported", "none", "unknown"]),
  resolution: resolution.nullable(),
});
type Compact = z.infer<typeof compact>;
type Stat = z.infer<typeof privateLibraryStatistics>;
export type LibrarySourceData = {
  source: string;
  kind: "radarr" | "sonarr";
  observedAt: string;
  rows: Compact[];
  statistics: Stat;
  versionRows?: NativeLibraryVersion[];
};
export type NativeLibraryVersion = Compact &
  Pick<
    LibraryRowMetadata,
    | "genreKeys"
    | "rating"
    | "endedSeries"
    | "runtimeMinutes"
    | "tagIds"
    | "qualityProfileId"
    | "director"
    | "cast"
    | "fileMetadata"
    | "fileQualityMetadata"
    | "seriesStructure"
  > & {
    nativeId: number;
    year: number;
    declaredBytes: number | null;
    declaredEpisodeFiles: number | null;
    addedAt: string | null;
    configuredCutoffId?: number;
  };
type Query = z.infer<typeof privateLibraryOverviewInput>;
type Output = z.infer<typeof privateLibraryOverviewOutput>;
export function matchesLibraryOverview(out: Output, q: Query) {
  return (
    out.sources.length === q.sources.length &&
    out.sources.every((s, i) => s.source === q.sources[i]) &&
    out.page === q.page &&
    out.filterKind === q.filterKind &&
    out.duplicatesOnly === q.duplicatesOnly
  );
}
type Bucket = {
  copyCount: number;
  titles: Set<string>;
  files: z.infer<typeof files>;
  monitoring: z.infer<typeof monitoring>;
  resolutions: Set<z.infer<typeof resolution>>;
};
export function projectLibraryOverview(
  q: Query,
  observations: (LibrarySourceData | null)[],
  observedAt: string,
) {
  if (observations.length !== q.sources.length) return null;
  const groups = new Map<
    string,
    {
      kind: z.infer<typeof kind>;
      canonicalId: number;
      copies: Map<string, Bucket>;
    }
  >();
  const entries: z.infer<typeof sourceEntry>[] = [];
  let observedCopies = 0,
    unknownIdentityCopies = 0,
    observedSources = 0;
  for (const [i, s] of observations.entries()) {
    const source = q.sources[i]!;
    if (!s) {
      entries.push({ source, state: "unavailable" });
      continue;
    }
    if (
      s.source !== source ||
      s.rows.length > 10000 ||
      !privateLibraryStatistics.safeParse(s.statistics).success
    )
      return null;
    let unknown = 0;
    observedSources++;
    observedCopies += s.rows.length;
    for (const raw of s.rows) {
      const parsed = compact.safeParse(raw);
      if (!parsed.success) return null;
      const row = parsed.data;
      if (row.canonicalId === null) {
        unknown++;
        continue;
      }
      const kind = s.kind === "radarr" ? "film" : "series",
        k = kind + ":" + row.canonicalId;
      let group = groups.get(k);
      if (!group) {
        group = { kind, canonicalId: row.canonicalId, copies: new Map() };
        groups.set(k, group);
      }
      let copy = group.copies.get(source);
      if (!copy) {
        copy = {
          copyCount: 0,
          titles: new Set(),
          files: { reported: 0, none: 0, unknown: 0 },
          monitoring: { monitored: 0, unmonitored: 0 },
          resolutions: new Set(),
        };
        group.copies.set(source, copy);
      }
      copy.copyCount++;
      copy.titles.add(row.title);
      copy.files[row.fileState]++;
      copy.monitoring[row.monitored ? "monitored" : "unmonitored"]++;
      if (row.resolution !== null) copy.resolutions.add(row.resolution);
    }
    unknownIdentityCopies += unknown;
    entries.push({
      source,
      state: "observed",
      kind: s.kind,
      observedAt: s.observedAt,
      copies: s.rows.length,
      unknownIdentityCopies: unknown,
      statistics: s.statistics,
    });
  }
  if (!observedSources) return null;
  let multiSourceDuplicateWorks = 0,
    multiSourceDuplicateCopies = 0;
  const rows: z.infer<typeof group>[] = [];
  for (const g of groups.values()) {
    const sourceCount = g.copies.size,
      copyCount = [...g.copies.values()].reduce(
        (sum, c) => sum + c.copyCount,
        0,
      );
    if (sourceCount > 1) {
      multiSourceDuplicateWorks++;
      multiSourceDuplicateCopies += copyCount;
    }
    if (
      (q.duplicatesOnly && sourceCount < 2) ||
      (q.filterKind !== "all" && g.kind !== q.filterKind)
    )
      continue;
    rows.push({
      kind: g.kind,
      canonicalId: g.canonicalId,
      sourceCount,
      copyCount,
      copies: [...g.copies].map(([source, c]) => ({
        source,
        copyCount: c.copyCount,
        titleVariants: [...c.titles].sort().slice(0, 3),
        otherTitleVariants: Math.max(c.titles.size - 3, 0),
        files: c.files,
        monitoring: c.monitoring,
        resolutions: [...c.resolutions].sort((a, b) => a - b),
      })),
    });
  }
  rows.sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.canonicalId - b.canonicalId,
  );
  const out = privateLibraryOverviewOutput.safeParse({
    basis: "selected-source-catalogues-known-external-identities-only",
    observedAt,
    sources: entries,
    partial: observedSources !== entries.length,
    observedSources,
    observedCopies,
    knownIdentityCopies: observedCopies - unknownIdentityCopies,
    unknownIdentityCopies,
    knownDistinctWorks: groups.size,
    multiSourceDuplicateWorks,
    multiSourceDuplicateCopies,
    physicalStorageTotal: null,
    page: q.page,
    filterKind: q.filterKind,
    duplicatesOnly: q.duplicatesOnly,
    total: rows.length,
    nextPage: q.page * 20 < rows.length ? q.page + 1 : null,
    rows: rows.slice((q.page - 1) * 20, q.page * 20),
  });
  return out.success ? out.data : null;
}
type Options = Parameters<typeof createPrivateRead>[0];
type Permission = {
  customRead?: Parameters<
    ReturnType<typeof createPrivateRead>
  >[2]["customRead"];
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
  readRestriction?: () => Promise<ReadonlySet<string> | null>;
};
let overviewBusy = false;
export function createPrivateLibraryGroupRead(options: Options) {
  const active = createPrivateRead(options);
  return async <T>(
    actor: string,
    sources: string[],
    p: Permission,
    project: (
      observations: (LibrarySourceData | null)[],
      observedAt: string,
    ) => T | null,
    includeVersions = false,
    includeConfiguredCutoff = false,
    admitSnapshot?: (revisions: ReadonlyMap<string, string>) => boolean,
  ) => {
    const checked =
      privateLibraryOverviewInput.shape.sources.safeParse(sources);
    if (!checked.success || p.signal.aborted || overviewBusy) return null;
    overviewBusy = true;
    const q = { sources: checked.data },
      authorized = async () =>
        !p.signal.aborted &&
        (await p.stillSignedIn()) &&
        (!p.readRestriction || q.sources.every((s) => restriction?.has(s))) &&
        !p.signal.aborted;
    let restriction: ReadonlySet<string> | null = null;
    try {
      restriction = p.readRestriction
        ? await p.readRestriction()
        : new Set(q.sources);
      if (!(await authorized())) return null;
      const snapshots = new Map<string, string>(),
        observations: (LibrarySourceData | null)[] = [];
      for (const source of q.sources) {
        const stamp = await active(
          actor,
          source,
          p,
          async (_r, _i, permit, revision) =>
            (await permit.canContinue()) ? revision : null,
        );
        if (stamp.state !== "available") return null;
        snapshots.set(source, stamp.value);
      }
      if (admitSnapshot && !admitSnapshot(snapshots)) return null;
      for (const source of q.sources) {
        const current = await active(
          actor,
          source,
          p,
          async (read, target, permit, revision) => {
            if (
              revision !== snapshots.get(source) ||
              !(await permit.canContinue())
            )
              return null;
            const status = await createVerifiedArrStatus(read)(target, permit);
            if (status.state !== "reachable" || !(await permit.canContinue()))
              return null;
            // Opt-in source-local configured target only, never per-file compliance.
            const readProfiles = includeConfiguredCutoff
              ? createVerifiedPrivateQualityProfileReader(read)
              : null;
            const firstProfiles = readProfiles
              ? await readProfiles(target, permit, { source })
              : null;
            if (!(await permit.canContinue())) return null;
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
            const lastProfiles = readProfiles
              ? await readProfiles(target, permit, { source })
              : null;
            if (!(await permit.canContinue())) return null;
            const stableCutoffs =
              firstProfiles?.state === "observed" &&
              lastProfiles?.state === "observed" &&
              firstProfiles.kind === lastProfiles.kind &&
              JSON.stringify(
                [...firstProfiles.profiles].sort((a, b) => a.id - b.id),
              ) ===
                JSON.stringify(
                  [...lastProfiles.profiles].sort((a, b) => a.id - b.id),
                )
                ? new Map(
                    lastProfiles.profiles.map((profile) => [
                      profile.id,
                      profile.cutoffId,
                    ]),
                  )
                : new Map<number, number>();
            const observedAt = new Date().toISOString();
            const native =
              catalogue.kind === "radarr"
                ? catalogue.library.movies.map((r) => ({
                    ...r,
                    files: r.hasFile
                      ? ("reported" as const)
                      : ("none" as const),
                  }))
                : catalogue.library.series.map((r) => ({
                    ...r,
                    files:
                      "reportedEpisodeFiles" in r &&
                      typeof r.reportedEpisodeFiles === "number"
                        ? r.reportedEpisodeFiles > 0
                          ? ("reported" as const)
                          : ("none" as const)
                        : ("unknown" as const),
                  }));
            const rows: Compact[] = native.map((r) => ({
              title: r.title,
              canonicalId:
                "canonicalId" in r && typeof r.canonicalId === "number"
                  ? r.canonicalId
                  : null,
              monitored: r.monitored,
              fileState: r.files,
              resolution:
                "reportedResolution" in r &&
                resolution.safeParse(r.reportedResolution).success
                  ? (r.reportedResolution as z.infer<typeof resolution>)
                  : null,
            }));
            const statistics = projectPrivateLibraryStatistics(
              catalogue.kind,
              source,
              native,
              observedAt,
            );
            const validCount = (value: unknown): value is number =>
              typeof value === "number" &&
              Number.isSafeInteger(value) &&
              value >= 0;
            const versionRows: NativeLibraryVersion[] | undefined =
              includeVersions
                ? native.map((r, i) => {
                    const base = rows[i]!;
                    const size =
                      catalogue.kind === "radarr" && "reportedFileBytes" in r
                        ? r.reportedFileBytes
                        : catalogue.kind === "sonarr" &&
                            "reportedSeriesBytes" in r
                          ? r.reportedSeriesBytes
                          : null;
                    const episodeFiles =
                      catalogue.kind === "sonarr" && "reportedEpisodeFiles" in r
                        ? r.reportedEpisodeFiles
                        : null;
                    const added = "nativeAddedAt" in r ? r.nativeAddedAt : null;
                    const genres = nativeGenres.safeParse(
                      "genreKeys" in r ? r.genreKeys : undefined,
                    );
                    const rating = nativeRating.safeParse(
                      "rating" in r ? r.rating : undefined,
                    );
                    const runtime = libraryRuntime.safeParse(
                      "runtimeMinutes" in r ? r.runtimeMinutes : undefined,
                    );
                    const tags = libraryTagIds.safeParse(
                      "tagIds" in r ? r.tagIds : undefined,
                    );
                    const profile = libraryProfileId.safeParse(
                      "qualityProfileId" in r ? r.qualityProfileId : undefined,
                    );
                    const configuredCutoff = profile.success
                      ? libraryProfileId.safeParse(
                          stableCutoffs.get(profile.data),
                        )
                      : null;
                    const director = libraryPersonName.safeParse(
                      "director" in r ? r.director : undefined,
                    );
                    const cast = libraryCastNames.safeParse(
                      "cast" in r ? r.cast : undefined,
                    );
                    const technical = libraryFileMetadata.safeParse(
                      "fileMetadata" in r ? r.fileMetadata : undefined,
                    );
                    const fileQuality = libraryFileQualityMetadata.safeParse(
                      "fileQualityMetadata" in r
                        ? r.fileQualityMetadata
                        : undefined,
                    );
                    const structure = librarySeriesStructure.safeParse(
                      "seriesStructure" in r ? r.seriesStructure : undefined,
                    );

                    return {
                      ...base,
                      nativeId: r.id,
                      year: r.year,
                      declaredBytes:
                        validCount(size) &&
                        (catalogue.kind === "sonarr" ||
                          (base.fileState === "reported" && size > 0))
                          ? size
                          : null,
                      declaredEpisodeFiles: validCount(episodeFiles)
                        ? episodeFiles
                        : null,
                      addedAt:
                        typeof added === "string" &&
                        nativeAddedAt.safeParse(added).success
                          ? added
                          : null,
                      ...(genres.success ? { genreKeys: genres.data } : {}),
                      ...(rating.success ? { rating: rating.data } : {}),
                      ...(runtime.success
                        ? { runtimeMinutes: runtime.data }
                        : {}),
                      ...(tags.success ? { tagIds: tags.data } : {}),
                      ...(profile.success
                        ? { qualityProfileId: profile.data }
                        : {}),
                      ...(configuredCutoff?.success
                        ? { configuredCutoffId: configuredCutoff.data }
                        : {}),
                      ...(director.success ? { director: director.data } : {}),
                      ...(cast.success ? { cast: cast.data } : {}),
                      ...(catalogue.kind === "radarr" &&
                      base.fileState === "reported" &&
                      technical.success
                        ? { fileMetadata: technical.data }
                        : {}),
                      ...(catalogue.kind === "radarr" &&
                      base.fileState === "reported" &&
                      fileQuality.success
                        ? { fileQualityMetadata: fileQuality.data }
                        : {}),
                      ...(catalogue.kind === "sonarr" && structure.success
                        ? { seriesStructure: structure.data }
                        : {}),
                      ...("endedSeries" in r &&
                      typeof r.endedSeries === "boolean"
                        ? { endedSeries: r.endedSeries }
                        : {}),
                    };
                  })
                : undefined;
            return {
              source,
              kind: catalogue.kind,
              observedAt,
              rows,
              statistics,
              ...(versionRows ? { versionRows } : {}),
            };
          },
        );
        if (
          current.state === "not-approved" ||
          current.state === "draft-changed"
        )
          return null;
        observations.push(current.state === "available" ? current.value : null);
      }
      restriction = p.readRestriction
        ? await p.readRestriction()
        : new Set(q.sources);
      if (!(await authorized())) return null;
      for (const source of q.sources) {
        const again = await active(
          actor,
          source,
          p,
          async (_r, _i, permit, revision) =>
            (await permit.canContinue()) ? revision : null,
        );
        if (
          again.state !== "available" ||
          again.value !== snapshots.get(source)
        )
          return null;
      }
      restriction = p.readRestriction
        ? await p.readRestriction()
        : new Set(q.sources);
      if (!(await authorized())) return null;
      return project(observations, new Date().toISOString());
    } finally {
      overviewBusy = false;
    }
  };
}

export function createPrivateLibraryOverview(options: Options) {
  const read = createPrivateLibraryGroupRead(options);
  return async (actor: string, input: unknown, p: Permission) => {
    const checked = privateLibraryOverviewInput.safeParse(input);
    if (!checked.success) return null;
    const q = checked.data;
    return read(actor, q.sources, p, (observations, at) =>
      projectLibraryOverview(q, observations, at),
    );
  };
}
