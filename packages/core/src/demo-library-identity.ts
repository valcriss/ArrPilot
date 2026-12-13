import type {
  DemoNativeFilmProfile,
  DemoNativeQuality,
} from "./demo-native-film-profile.js";
import {
  demoSourceIdPattern,
  maxDemoSources,
  type DemoSourceResult,
} from "./demo-library.js";
import { readDemoMoviesResult, type DemoMovie } from "./demo-movies.js";
import { readDemoSeriesResult, type DemoSeries } from "./demo-series.js";

import type { DemoFilmQualityFacts } from "./demo-film-quality.js";
import type { DemoGenre } from "./demo-genres.js";
import type { DemoEpisodeFacts } from "./demo-missing-episodes.js";
import type { DemoFilmReleaseEvidence } from "./demo-missing-films.js";

import type { DemoFinaleType } from "./demo-season-milestones.js";

type WorkKind = "sonarr" | "radarr";
export type DemoWorkEvidence = { canonicalId?: number; imdbId?: string };
export type DemoWorkCopy = DemoWorkEvidence & {
  genres?: readonly DemoGenre[];
} & (
    | {
        kind: "sonarr";
        source: string;
        media: DemoSeries;
        /** Optional test fixture evidence for an independently observed file. */
        episodeReleaseFiles?: readonly {
          episodeId: number;
          fileId: number;
          resolution: number | null;
          sizeBytes: number | null;
          customFormatScore: number | null;
        }[];
        episodeQualityProfile?: {
          id: number;
          cutoff: number;
          /** Authorized native quality IDs in ascending profile order. */
          ranks: readonly number[];
          files: readonly {
            episodeId: number;
            profileId: number;
            qualityId: number;
          }[];
        };
        episodeEvidence?: readonly (Omit<DemoEpisodeFacts, "inProgress"> & {
          nativeId: number;
          announcedOn?: string;
          broadcastAt?: string;
          finaleType?: DemoFinaleType;
        })[];
      }
    | {
        kind: "radarr";
        source: string;
        media: DemoMovie;
        releaseEvidence?: DemoFilmReleaseEvidence;
        nativeProfileId?: number;
        nativeQuality?: DemoNativeQuality;
        nativeProfile?: DemoNativeFilmProfile | null;
        matchedFormats?: DemoFilmQualityFacts["matchedFormats"];
        mediaInfo?: DemoFilmQualityFacts["mediaInfo"];
        declaredFormatScore?: number | null;
        declaredResolution?: NonNullable<DemoFilmQualityFacts["observed"]>;
      }
  );
type DemoWorkIdentity = { service: "tvdb" | "tmdb"; id: number };
export type DemoWorkGroup = {
  identity: DemoWorkIdentity;
  kind: WorkKind;
  copies: DemoWorkCopy[];
};
export type DemoWorkIndex = {
  works: DemoWorkGroup[];
  unresolved: {
    reason: "missing-id" | "conflicting-ids";
    copy: DemoWorkCopy;
  }[];
};

function integerId(id: unknown): id is number {
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0;
}

const imdbPattern = /^tt[0-9]{7,12}$/;

export function readDemoWorkEvidence(
  kind: WorkKind,
  value: unknown,
): DemoWorkEvidence {
  if (typeof value !== "object" || value === null) return {};
  const field = kind === "sonarr" ? "tvdbId" : "tmdbId";
  const canonicalId =
    field in value ? (value as Record<string, unknown>)[field] : undefined;
  const imdbId = "imdbId" in value ? value.imdbId : undefined;
  return {
    ...(integerId(canonicalId) ? { canonicalId } : {}),
    ...(typeof imdbId === "string" && imdbPattern.test(imdbId)
      ? { imdbId }
      : {}),
  };
}

function compareText(a: string, b: string): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

function keyFor(kind: WorkKind, canonicalId: number) {
  return kind + ":" + canonicalId;
}

const serviceFor = { sonarr: "tvdb", radarr: "tmdb" } as const;

function compareCopies(a: DemoWorkCopy, b: DemoWorkCopy): number {
  return (
    compareText(a.kind, b.kind) ||
    compareText(a.source, b.source) ||
    a.media.id - b.media.id
  );
}

/** Index only the authorized full snapshot, before pagination. Never infer
 * identity from title, year, native ID or IMDb alone. Ambiguous canonical
 * groups remain visible as separate unresolved exemplars. */
export function indexDemoWorks(input: readonly DemoWorkCopy[]): DemoWorkIndex {
  const copies = [...input].sort(compareCopies);
  const localIds = new Set<string>();
  const byCanonical = new Map<string, DemoWorkGroup>();
  const byImdb = new Map<string, Set<string>>();
  const conflicts = new Set<string>();
  const lastImdb = new Map<string, string>();

  for (const copy of copies) {
    const { kind, source, media, canonicalId, imdbId } = copy;
    const localId = source + ":" + media.id;
    if (
      !demoSourceIdPattern.test(source) ||
      !integerId(media.id) ||
      localIds.has(localId)
    ) {
      throw new Error("Invalid demo copy reference");
    }
    localIds.add(localId);
    if (!integerId(canonicalId)) continue;
    const key = keyFor(kind, canonicalId);
    let work = byCanonical.get(key);
    if (work === undefined) {
      work = {
        identity: { service: serviceFor[kind], id: canonicalId },
        kind,
        copies: [],
      };
      byCanonical.set(key, work);
    }
    work.copies.push(copy);
    if (imdbId === undefined || !imdbPattern.test(imdbId)) continue;
    if (lastImdb.has(key) && lastImdb.get(key) !== imdbId) conflicts.add(key);
    lastImdb.set(key, imdbId);
    // Film and TV identifiers have separate canonical namespaces.
    const reference = kind + ":" + imdbId;
    const matching = byImdb.get(reference) ?? new Set<string>();
    matching.add(key);
    byImdb.set(reference, matching);
  }

  for (const matching of byImdb.values()) {
    if (matching.size < 2) continue;
    for (const key of matching) conflicts.add(key);
  }

  const works = [...byCanonical]
    .filter(([key]) => !conflicts.has(key))
    .map(([, group]) => group)
    .sort(
      (a, b) => compareText(a.kind, b.kind) || a.identity.id - b.identity.id,
    );
  const unresolved: DemoWorkIndex["unresolved"] = [];
  for (const copy of copies) {
    if (!integerId(copy.canonicalId))
      unresolved.push({ reason: "missing-id", copy });
    else if (conflicts.has(keyFor(copy.kind, copy.canonicalId)))
      unresolved.push({ reason: "conflicting-ids", copy });
  }
  return { works, unresolved };
}

export const demoLibraryWorksPath = "/api/v1/demo/library/works";

export type DemoObservedCopy =
  | { kind: "sonarr"; source: string; media: DemoSeries }
  | { kind: "radarr"; source: string; media: DemoMovie };
export type DemoWorksResult = {
  works: {
    identity: DemoWorkIdentity;
    kind: WorkKind;
    copies: DemoObservedCopy[];
  }[];
  unresolved: {
    reason: "missing-id" | "conflicting-ids";
    copy: DemoObservedCopy;
  }[];
  sources: Pick<DemoSourceResult, "id" | "kind" | "status">[];
};

function observed(copy: DemoWorkCopy): DemoObservedCopy {
  if (copy.kind === "sonarr")
    return { kind: "sonarr", source: copy.source, media: copy.media };
  return { kind: "radarr", source: copy.source, media: copy.media };
}

export function summarizeDemoWorks(
  copies: readonly DemoWorkCopy[],
  sources: readonly DemoWorksResult["sources"][number][],
): DemoWorksResult {
  const trusted = new Map(
    sources
      .filter((source) => source.status === "available")
      .map(({ id, kind }) => [id, kind]),
  );
  const { works, unresolved } = indexDemoWorks(
    copies.filter(({ source, kind }) => trusted.get(source) === kind),
  );
  return {
    works: works.map(({ identity, kind, copies }) => ({
      identity,
      kind,
      copies: copies.map(observed),
    })),
    unresolved: unresolved.map(({ reason, copy }) => ({
      reason,
      copy: observed(copy),
    })),
    sources: sources.map(({ id, kind, status }) => ({ id, kind, status })),
  };
}

export function readDemoWorksResult(value: unknown): DemoWorksResult | null {
  const maxCopies = maxDemoSources * 20;
  if (
    typeof value !== "object" ||
    value === null ||
    !("works" in value) ||
    !Array.isArray(value.works) ||
    value.works.length > maxCopies ||
    !("unresolved" in value) ||
    !Array.isArray(value.unresolved) ||
    value.unresolved.length > maxCopies ||
    !("sources" in value) ||
    !Array.isArray(value.sources) ||
    value.sources.length > maxDemoSources
  )
    return null;

  const sources: DemoWorksResult["sources"] = [];
  const bySource = new Map<string, DemoWorksResult["sources"][number]>();
  for (const raw of value.sources as unknown[]) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("id" in raw) ||
      typeof raw.id !== "string" ||
      !demoSourceIdPattern.test(raw.id) ||
      bySource.has(raw.id) ||
      !("kind" in raw) ||
      (raw.kind !== "sonarr" && raw.kind !== "radarr") ||
      !("status" in raw) ||
      (raw.status !== "available" && raw.status !== "unavailable")
    )
      return null;
    const { id, kind, status } = raw;
    const source: DemoWorksResult["sources"][number] = { id, kind, status };
    sources.push(source);
    bySource.set(id, source);
  }

  const references = new Set<string>();
  function readCopy(raw: unknown): DemoObservedCopy | null {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("kind" in raw) ||
      !("media" in raw) ||
      !("source" in raw) ||
      typeof raw.source !== "string"
    )
      return null;
    const { source, kind, media } = raw;
    const observed = bySource.get(source);
    if (
      observed?.status !== "available" ||
      observed.kind !== kind ||
      references.size >= maxCopies
    )
      return null;
    let copy: DemoObservedCopy;
    if (kind === "sonarr") {
      const row = readDemoSeriesResult({ series: [media] })?.series[0];
      if (row === undefined) return null;
      copy = { source, kind, media: row };
    } else if (kind === "radarr") {
      const row = readDemoMoviesResult({ movies: [media] })?.movies[0];
      if (row === undefined) return null;
      copy = { source, kind, media: row };
    } else return null;
    const key = source + ":" + copy.media.id;
    if (references.has(key)) return null;
    references.add(key);
    return copy;
  }
  const works: DemoWorksResult["works"] = [];
  const unresolved: DemoWorksResult["unresolved"] = [];
  const identities = new Set<string>();
  for (const raw of value.works as unknown[]) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("kind" in raw) ||
      (raw.kind !== "sonarr" && raw.kind !== "radarr") ||
      !("identity" in raw) ||
      typeof raw.identity !== "object" ||
      raw.identity === null ||
      !("service" in raw.identity) ||
      raw.identity.service !== serviceFor[raw.kind] ||
      !("id" in raw.identity) ||
      !integerId(raw.identity.id) ||
      !("copies" in raw) ||
      !Array.isArray(raw.copies) ||
      raw.copies.length < 1 ||
      raw.copies.length > maxCopies
    )
      return null;
    const { kind } = raw;
    const { id } = raw.identity;
    const service = serviceFor[kind];
    const key = service + ":" + id;
    if (identities.has(key)) return null;
    identities.add(key);
    const copies: DemoObservedCopy[] = [];
    for (const item of raw.copies as unknown[]) {
      const copy = readCopy(item);
      if (copy === null || copy.kind !== kind) return null;
      copies.push(copy);
    }
    works.push({ identity: { service, id }, kind, copies });
  }
  for (const raw of value.unresolved as unknown[]) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("reason" in raw) ||
      (raw.reason !== "missing-id" && raw.reason !== "conflicting-ids") ||
      !("copy" in raw)
    )
      return null;
    const copy = readCopy(raw.copy);
    if (copy === null) return null;
    unresolved.push({ reason: raw.reason, copy });
  }
  return { sources, works, unresolved };
}
