import { z } from "zod";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import { privateQualityProfileInput } from "./private-arr-quality-profile.js";
import {
  createVerifiedPrivateCatalogueRows,
  createVerifiedPrivateRadarrCollectionsReader,
  createVerifiedPrivateSonarrMonitoringSampleReader,
  createVerifiedRadarrMovieRegistrationObservation,
} from "./verified-arr-status.js";

const source = privateQualityProfileInput.shape.source;
const id = z.int().positive().max(2147483647);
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
  z.strictObject({ kind: z.literal("radarr-instance"), source }),
  z.strictObject({
    kind: z.literal("radarr-personal-list"),
    source,
    listId: z.uuidv4(),
  }),
]);
type Reference = z.infer<typeof qualityGoalGroupReference>;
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
        v.targets.every((t) => t.source === v.reference.source),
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
  reference: Reference,
  raw: unknown,
): Preview {
  const parsed = z.array(entry).safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.some(
      (v) =>
        v.source !== reference.source ||
        (reference.kind === "sonarr-series"
          ? v.target.kind !== "episode" ||
            v.target.seriesId !== reference.seriesId
          : v.target.kind !== "film"),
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
/** Exactly one owned list, two bounded pages at most. Reject mixed media
 * rather than dropping series silently; only film references are used. */
export async function readOwnedFilmGoalList(
  read: (page: number) => Promise<unknown>,
  listId: string,
): Promise<ListSnapshot> {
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
    new Set(items.map((v) => v.canonicalId)).size !== total
  )
    return { state: "unavailable" };
  if (items.some((v) => v.kind !== "film")) return { state: "mixed-kind" };
  return {
    state: "observed",
    ids: items.map((v) => v.canonicalId).sort((a, b) => a - b),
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
  reference: Reference,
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
