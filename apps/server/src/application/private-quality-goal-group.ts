import { z } from "zod";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import { privateQualityProfileInput } from "./private-arr-quality-profile.js";
import {
  createVerifiedPrivateCatalogueRows,
  createVerifiedPrivateRadarrCollectionsReader,
  createVerifiedPrivateSonarrMonitoringSampleReader,
  createVerifiedRadarrMovieRegistrationObservation,
  createVerifiedSonarrSeriesRegistrationObservation,
} from "./verified-arr-status.js";

const source = privateQualityProfileInput.shape.source;
const id = z.int().positive().max(2147483647);
const seriesIdentity = z.strictObject({ seriesId: id, tvdbId: id });
const seriesManifest = z
  .array(seriesIdentity)
  .min(1)
  .max(25)
  .refine(
    (rows) =>
      new Set(rows.map((r) => r.tvdbId)).size === rows.length &&
      rows.every((r, i) => i === 0 || rows[i - 1]!.seriesId < r.seriesId),
  );
export const mixedQualityGoalReference = z
  .strictObject({
    kind: z.literal("mixed-personal-list"),
    listId: z.uuidv4(),
    filmSource: source,
    seriesSource: source,
    series: seriesManifest.optional(),
  })
  .refine((v) => v.filmSource !== v.seriesSource);
export const qualityGoalGroupReference = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("sonarr-series"),
    source,
    seriesId: id,
    tvdbId: id,
  }),
  z.strictObject({
    kind: z.literal("radarr-collection"),
    source,
    collectionId: id,
    tmdbId: id,
  }),
  z.strictObject({
    kind: z.literal("sonarr-instance"),
    source,
    series: seriesManifest.optional(),
  }),
  z.strictObject({
    kind: z.literal("sonarr-personal-list"),
    source,
    listId: z.uuidv4(),
    series: seriesManifest.optional(),
  }),
  mixedQualityGoalReference,
  z.strictObject({ kind: z.literal("radarr-instance"), source }),
  z.strictObject({
    kind: z.literal("radarr-personal-list"),
    source,
    listId: z.uuidv4(),
  }),
]);
type Reference = z.infer<typeof qualityGoalGroupReference>;
/** A named series has a bounded, exact episode denominator, never a partial
 * selection or an aggregate over other series or instances. */
export function isProductionSonarrSeriesSelection(
  reference: unknown,
  targets: unknown,
): boolean {
  const ref = qualityGoalGroupReference.safeParse(reference);
  if (!ref.success || ref.data.kind !== "sonarr-series") return false;
  return projectQualityGoalGroup(ref.data, targets).state === "observed";
}
export type ProductionSonarrAggregateReference = Extract<
  Reference,
  { kind: "sonarr-instance" | "sonarr-personal-list" }
>;
export function isProductionSonarrAggregateReference(
  ref: Reference,
): ref is ProductionSonarrAggregateReference {
  return ref.kind === "sonarr-instance" || ref.kind === "sonarr-personal-list";
}
export function isProductionSonarrAggregateSelection(
  reference: unknown,
  targets: unknown,
): boolean {
  const ref = qualityGoalGroupReference.safeParse(reference);
  return (
    ref.success &&
    isProductionSonarrAggregateReference(ref.data) &&
    confirmedQualityGoalGroupReference(ref.data) &&
    projectQualityGoalGroup(ref.data, targets).state === "observed"
  );
}
export type ProductionRadarrNamedReference = Extract<
  Reference,
  { kind: "radarr-collection" | "radarr-instance" | "radarr-personal-list" }
>;
export function isProductionRadarrNamedReference(
  ref: Reference,
): ref is ProductionRadarrNamedReference {
  return (
    ref.kind === "radarr-collection" ||
    ref.kind === "radarr-instance" ||
    ref.kind === "radarr-personal-list"
  );
}
export function isProductionRadarrNamedSelection(
  reference: unknown,
  targets: unknown,
): boolean {
  const ref = qualityGoalGroupReference.safeParse(reference);
  return (
    ref.success &&
    isProductionRadarrNamedReference(ref.data) &&
    projectQualityGoalGroup(ref.data, targets).state === "observed"
  );
}
export type SingleQualityGoalGroupReference = Exclude<
  Reference,
  { kind: "mixed-personal-list" }
>;
export function qualityGoalGroupSources(ref: Reference): string[] {
  return ref.kind === "mixed-personal-list"
    ? [ref.filmSource, ref.seriesSource]
    : [ref.source];
}
type AggregateRef = Extract<
  Reference,
  { kind: "sonarr-instance" | "sonarr-personal-list" | "mixed-personal-list" }
>;
function isAggregate(ref: Reference): ref is AggregateRef {
  return (
    ref.kind === "sonarr-instance" ||
    ref.kind === "sonarr-personal-list" ||
    ref.kind === "mixed-personal-list"
  );
}
export function confirmedQualityGoalGroupReference(
  ref: Reference,
): ref is
  | Exclude<Reference, AggregateRef>
  | (AggregateRef & { series: z.infer<typeof seriesManifest> }) {
  return !isAggregate(ref) || ref.series !== undefined;
}
export function matchesQualityGoalGroupReference(
  request: Reference,
  observed: Reference,
) {
  if (
    request.kind === "mixed-personal-list" ||
    observed.kind === "mixed-personal-list"
  ) {
    return (
      request.kind === "mixed-personal-list" &&
      observed.kind === "mixed-personal-list" &&
      request.filmSource === observed.filmSource &&
      request.seriesSource === observed.seriesSource &&
      request.listId === observed.listId &&
      confirmedQualityGoalGroupReference(observed) &&
      (!request.series ||
        JSON.stringify(request.series) === JSON.stringify(observed.series))
    );
  }
  if (request.kind !== observed.kind || request.source !== observed.source)
    return false;
  if (isAggregate(request) && isAggregate(observed)) {
    return (
      confirmedQualityGoalGroupReference(observed) &&
      (request.kind !== "sonarr-personal-list" ||
        (observed.kind === "sonarr-personal-list" &&
          request.listId === observed.listId)) &&
      (!request.series ||
        JSON.stringify(request.series) === JSON.stringify(observed.series))
    );
  }
  return JSON.stringify(request) === JSON.stringify(observed);
}
const entry = z.strictObject({ source, target: isolatedReleaseTarget });
type Entry = z.infer<typeof entry>;
export const qualityGoalGroupPreviewOutput = z.discriminatedUnion("state", [
  z
    .strictObject({
      state: z.literal("observed"),
      reference: qualityGoalGroupReference,
      targets: z.array(entry).min(1).max(25),
      knownCount: z.int().min(1).max(25),
    })
    .refine(
      (v) =>
        v.targets.length === v.knownCount &&
        confirmedQualityGoalGroupReference(v.reference) &&
        groupTargetsMatch(v.reference, v.targets),
    ),
  z.strictObject({
    state: z.enum([
      "empty",
      "limit",
      "unregistered",
      "unavailable",
      "mixed-kind",
      "changed",
    ]),
    reference: qualityGoalGroupReference,
  }),
]);
type Preview = z.infer<typeof qualityGoalGroupPreviewOutput>;
export function groupTargetsMatch(reference: Reference, targets: Entry[]) {
  return (
    targets.every((t) => groupTargetMatches(reference, t)) &&
    qualityGoalGroupSources(reference).every((src) =>
      targets.some((t) => t.source === src),
    )
  );
}
function groupTargetMatches(reference: Reference, v: Entry) {
  if (reference.kind === "mixed-personal-list") {
    return v.target.kind === "film"
      ? v.source === reference.filmSource
      : v.source === reference.seriesSource &&
          !!reference.series?.some(
            (r) =>
              r.seriesId ===
              (v.target.kind === "episode" ? v.target.seriesId : 0),
          );
  }
  if (v.source !== reference.source) return false;
  return reference.kind === "sonarr-series"
    ? v.target.kind === "episode" && v.target.seriesId === reference.seriesId
    : isAggregate(reference)
      ? v.target.kind === "episode" &&
        !!reference.series?.some(
          (row) =>
            row.seriesId ===
            (v.target.kind === "episode" ? v.target.seriesId : 0),
        )
      : v.target.kind === "film";
}
function key(e: Entry) {
  const t = e.target;
  return JSON.stringify(
    t.kind === "film"
      ? [e.source, t.kind, t.movieId, t.tmdbId]
      : [
          e.source,
          t.kind,
          t.seriesId,
          t.episodeId,
          t.seasonNumber,
          t.episodeNumber,
        ],
  );
}
export function sameQualityGoalGroupTargets(a: Entry[], b: Entry[]) {
  const aa = a.map(key).sort(),
    bb = b.map(key).sort();
  return (
    aa.length === bb.length &&
    new Set(aa).size === aa.length &&
    new Set(bb).size === bb.length &&
    aa.every((v, i) => v === bb[i])
  );
}
export function projectQualityGoalGroup(
  reference: SingleQualityGoalGroupReference,
  raw: unknown,
): Preview {
  const parsed = z.array(entry).safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.some(
      (v) => v.source !== reference.source || !groupTargetMatches(reference, v),
    )
  )
    return { state: "unavailable", reference };
  const targets = parsed.data;
  if (!targets.length) return { state: "empty", reference };
  if (targets.length > 25) return { state: "limit", reference };
  const nativeIds = targets.map((t) =>
    t.target.kind === "film" ? t.target.movieId : t.target.episodeId,
  );
  const positions = targets.map((t) =>
    t.target.kind === "film"
      ? String(t.target.tmdbId)
      : [t.target.seriesId, t.target.seasonNumber, t.target.episodeNumber].join(
          ":",
        ),
  );
  if (
    new Set(nativeIds).size !== targets.length ||
    new Set(positions).size !== targets.length
  )
    return { state: "unavailable", reference };
  if (!sameQualityGoalGroupTargets(targets, targets))
    return { state: "unavailable", reference };
  return { state: "observed", reference, targets, knownCount: targets.length };
}
type ListSnapshot =
  | { state: "observed"; ids: number[]; version: number }
  | { state: "missing" | "empty" | "limit" | "unavailable" | "mixed-kind" };
export type OwnedQualityGoalMembership =
  | { state: "observed"; films: number[]; series: number[]; version: number }
  | { state: "missing" | "empty" | "limit" | "unavailable" };
/** Exactly one owned list, up to 25 canonical identities over two complete
 * pages of the same version. Film and series IDs belong to distinct namespaces. */
export async function readOwnedQualityGoalMembership(
  read: (page: number) => Promise<unknown>,
  listId: string,
): Promise<OwnedQualityGoalMembership> {
  const row = z.object({
    kind: z.enum(["film", "series"]),
    canonicalId: id,
    position: z.int().min(1).max(1000),
  });
  const pageSchema = z.object({
    state: z.literal("visible"),
    list: z.object({
      id: z.uuidv4(),
      owned: z.boolean(),
      version: z.int().positive(),
      itemCount: z.int().min(0).max(1000),
    }),
    page: z.int().positive(),
    total: z.int().min(0).max(1000),
    nextPage: z.int().positive().nullable(),
    items: z.array(row).max(20),
  });
  const firstRaw = await read(1);
  if (
    firstRaw &&
    typeof firstRaw === "object" &&
    "state" in firstRaw &&
    firstRaw.state === "not-visible"
  )
    return { state: "missing" };
  const first = pageSchema.safeParse(firstRaw);
  if (
    !first.success ||
    first.data.list.id !== listId ||
    first.data.page !== 1 ||
    first.data.total !== first.data.list.itemCount
  )
    return { state: "unavailable" };
  if (!first.data.list.owned) return { state: "missing" };
  const total = first.data.total;
  if (total === 0) return { state: "empty" };
  if (total > 25) return { state: "limit" };
  const version = first.data.list.version,
    items = [...first.data.items];
  if (total > 20) {
    if (first.data.nextPage !== 2 || items.length !== 20)
      return { state: "unavailable" };
    const second = pageSchema.safeParse(await read(2));
    if (
      !second.success ||
      !second.data.list.owned ||
      second.data.list.id !== listId ||
      second.data.list.version !== version ||
      second.data.list.itemCount !== total ||
      second.data.total !== total ||
      second.data.page !== 2 ||
      second.data.nextPage !== null
    )
      return { state: "unavailable" };
    items.push(...second.data.items);
  } else if (first.data.nextPage !== null) return { state: "unavailable" };
  if (
    items.length !== total ||
    items.some((v, i) => v.position !== i + 1) ||
    new Set(items.map((v) => v.kind + ":" + v.canonicalId)).size !== total
  )
    return { state: "unavailable" };
  return {
    state: "observed",
    films: items
      .filter((v) => v.kind === "film")
      .map((v) => v.canonicalId)
      .sort((a, b) => a - b),
    series: items
      .filter((v) => v.kind === "series")
      .map((v) => v.canonicalId)
      .sort((a, b) => a - b),
    version,
  };
}
/** A single-source list must be homogeneous; never drop the other kind. */
export async function readOwnedGoalList(
  read: (page: number) => Promise<unknown>,
  listId: string,
  expectedKind: "film" | "series" = "film",
): Promise<ListSnapshot> {
  const snapshot = await readOwnedQualityGoalMembership(read, listId);
  if (snapshot.state !== "observed") return snapshot;
  const { films, series, version } = snapshot;
  if (expectedKind === "film" ? series.length > 0 : films.length > 0)
    return { state: "mixed-kind" };
  return {
    state: "observed",
    ids: expectedKind === "film" ? films : series,
    version,
  };
}
type Options = Parameters<typeof createVerifiedPrivateCatalogueRows>[0];
type Input = Parameters<
  ReturnType<typeof createVerifiedPrivateCatalogueRows>
>[0];
type Permit = Parameters<
  ReturnType<typeof createVerifiedPrivateCatalogueRows>
>[1];
/** All observations are native, bounded, and source-fenced. A partial set is
 * never accepted as a goal's denominator. Collections reflect locally known members only. */
export async function observeQualityGoalGroup(
  options: Options,
  input: Input,
  permit: Permit,
  reference: SingleQualityGoalGroupReference,
  list?: () => Promise<ListSnapshot>,
  existingGoal = false,
  expectedListIds?: number[],
): Promise<Preview> {
  const unavailable = { state: "unavailable", reference } as const;
  if (
    input.instanceId !== reference.source ||
    !permit ||
    permit.signal.aborted ||
    !(await permit.canContinue())
  )
    return unavailable;
  if (reference.kind === "sonarr-series") {
    if (input.kind !== "Sonarr") return unavailable;
    const sample = await createVerifiedPrivateSonarrMonitoringSampleReader(
      options,
    )(input, permit, reference.seriesId, reference.tvdbId);
    if (!sample || !(await permit.canContinue())) return unavailable;
    return projectQualityGoalGroup(
      reference,
      sample.episodes.map((row) => ({
        source: reference.source,
        target: {
          kind: "episode",
          seriesId: reference.seriesId,
          episodeId: row.episodeId,
          seasonNumber: row.seasonNumber,
          episodeNumber: row.episodeNumber,
        },
      })),
    );
  }
  if (isAggregate(reference)) {
    if (input.kind !== "Sonarr") return unavailable;
    const readManifest = async () => {
      if (reference.kind === "sonarr-personal-list") {
        if (!list) return { state: "unavailable" } as const;
        const snapshot = await list();
        if (snapshot.state !== "observed")
          return { state: snapshot.state } as const;
        if (
          reference.series &&
          JSON.stringify(
            reference.series.map((r) => r.tvdbId).sort((a, b) => a - b),
          ) !== JSON.stringify(snapshot.ids)
        )
          return { state: "changed" } as const;
        const series = [];
        for (const tvdbId of snapshot.ids) {
          if (!(await permit.canContinue()))
            return { state: "unavailable" } as const;
          const registration =
            await createVerifiedSonarrSeriesRegistrationObservation(options)(
              input,
              permit,
              tvdbId,
            );
          if (!registration) return { state: "unavailable" } as const;
          series.push({ seriesId: registration.nativeSeriesId, tvdbId });
        }
        const sorted = series.sort((a, b) => a.seriesId - b.seriesId);
        return seriesManifest.safeParse(sorted).success
          ? ({
              state: "observed",
              series: sorted,
              version: snapshot.version,
            } as const)
          : ({ state: "unavailable" } as const);
      }
      const rows = await createVerifiedPrivateCatalogueRows(options)(
        input,
        permit,
      );
      if (!rows) return { state: "unavailable" } as const;
      if (rows.length === 0) return { state: "empty" } as const;
      if (rows.length > 25) return { state: "limit" } as const;
      const series = rows
        .map((r) => ({ seriesId: r.nativeId, tvdbId: r.canonicalId }))
        .sort((a, b) => a.seriesId - b.seriesId);
      const parsed = seriesManifest.safeParse(series);
      return parsed.success
        ? ({ state: "observed", series: parsed.data, version: null } as const)
        : ({ state: "unavailable" } as const);
    };
    const first = await readManifest();
    if (first.state !== "observed") {
      if (first.state === "missing")
        return existingGoal ? { state: "empty", reference } : unavailable;
      if (
        first.state === "empty" ||
        first.state === "limit" ||
        first.state === "mixed-kind" ||
        first.state === "changed"
      )
        return { state: first.state, reference };
      return unavailable;
    }
    const observed = { ...reference, series: first.series };
    if (!matchesQualityGoalGroupReference(reference, observed))
      return { state: "changed", reference };
    const targets: Entry[] = [];
    for (const row of first.series) {
      if (!(await permit.canContinue())) return unavailable;
      const sample = await createVerifiedPrivateSonarrMonitoringSampleReader(
        options,
      )(input, permit, row.seriesId, row.tvdbId);
      if (!sample) return unavailable;
      for (const ep of sample.episodes) {
        const target = entry.safeParse({
          source: reference.source,
          target: {
            kind: "episode",
            seriesId: row.seriesId,
            episodeId: ep.episodeId,
            seasonNumber: ep.seasonNumber,
            episodeNumber: ep.episodeNumber,
          },
        });
        if (!target.success) return unavailable;
        targets.push(target.data);
        if (targets.length > 25) return { state: "limit", reference };
      }
    }
    const last = await readManifest();
    if (
      last.state !== "observed" ||
      last.version !== first.version ||
      JSON.stringify(last.series) !== JSON.stringify(first.series) ||
      !(await permit.canContinue())
    )
      return unavailable;
    return projectQualityGoalGroup(observed, targets);
  }
  if (input.kind !== "Radarr") return unavailable;
  if (reference.kind === "radarr-instance") {
    const rows = await createVerifiedPrivateCatalogueRows(options)(
      input,
      permit,
    );
    if (!rows || !(await permit.canContinue())) return unavailable;
    if (rows.length > 25) return { state: "limit", reference };
    return projectQualityGoalGroup(
      reference,
      rows.map((row) => ({
        source: reference.source,
        target: {
          kind: "film",
          movieId: row.nativeId,
          tmdbId: row.canonicalId,
        },
      })),
    );
  }
  if (reference.kind === "radarr-personal-list") {
    if (!list) return unavailable;
    const first = await list();
    if (first.state !== "observed")
      return first.state === "missing"
        ? existingGoal
          ? { state: "empty", reference }
          : unavailable
        : first.state === "empty" ||
            first.state === "limit" ||
            first.state === "mixed-kind"
          ? { state: first.state, reference }
          : unavailable;
    if (
      expectedListIds &&
      JSON.stringify([...expectedListIds].sort((a, b) => a - b)) !==
        JSON.stringify(first.ids)
    )
      return { state: "changed", reference };
    const targets: Entry[] = [];
    for (const tmdbId of first.ids) {
      if (!(await permit.canContinue())) return unavailable;
      const registered = await createVerifiedRadarrMovieRegistrationObservation(
        options,
      )(input, permit, tmdbId);
      if (!registered) return unavailable;
      targets.push({
        source: reference.source,
        target: { kind: "film", movieId: registered.nativeMovieId, tmdbId },
      });
    }
    const last = await list();
    if (
      last.state !== "observed" ||
      last.version !== first.version ||
      JSON.stringify(last.ids) !== JSON.stringify(first.ids) ||
      !(await permit.canContinue())
    )
      return unavailable;
    return projectQualityGoalGroup(reference, targets);
  }
  const query = {
    source: reference.source,
    selection: { mode: "tmdb", id: reference.tmdbId },
  };
  const read = createVerifiedPrivateRadarrCollectionsReader(options);
  const first = await read(input, permit, query);
  if (
    first?.state !== "detail" ||
    first.collection.nativeId !== reference.collectionId
  )
    return unavailable;
  if (first.collection.members.length > 25)
    return { state: "limit", reference };
  if (
    first.collection.members.some(
      (m) => m.registration !== "reported-registered",
    )
  )
    return { state: "unregistered", reference };
  const targets: Entry[] = [];
  for (const member of first.collection.members) {
    if (!(await permit.canContinue())) return unavailable;
    const registered = await createVerifiedRadarrMovieRegistrationObservation(
      options,
    )(input, permit, member.tmdbId);
    if (!registered) return unavailable;
    targets.push({
      source: reference.source,
      target: {
        kind: "film",
        movieId: registered.nativeMovieId,
        tmdbId: member.tmdbId,
      },
    });
  }
  const last = await read(input, permit, query);
  const members = (c: typeof first.collection) =>
    c.members.map((m) => [m.tmdbId, m.registration].join(":")).sort();
  if (
    last?.state !== "detail" ||
    last.collection.nativeId !== reference.collectionId ||
    JSON.stringify(members(first.collection)) !==
      JSON.stringify(members(last.collection)) ||
    !(await permit.canContinue())
  )
    return unavailable;
  return projectQualityGoalGroup(reference, targets);
}
