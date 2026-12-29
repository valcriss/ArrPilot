import { z } from "zod";
import {
  projectQualityGoalGroup,
  qualityGoalGroupPreviewOutput,
  mixedQualityGoalReference,
  type OwnedQualityGoalMembership,
} from "./private-quality-goal-group.js";
export { mixedQualityGoalReference } from "./private-quality-goal-group.js";
type Known = Extract<OwnedQualityGoalMembership, { state: "observed" }>;
export function sameMixedGoalMembership(
  a: OwnedQualityGoalMembership,
  b: OwnedQualityGoalMembership,
): boolean {
  return (
    a.state === "observed" &&
    b.state === "observed" &&
    a.version === b.version &&
    JSON.stringify(a.films) === JSON.stringify(b.films) &&
    JSON.stringify(a.series) === JSON.stringify(b.series)
  );
}
function exactIds(a: number[], b: number[]) {
  const aa = [...a].sort((x, y) => x - y),
    bb = [...b].sort((x, y) => x - y);
  return (
    aa.length === bb.length &&
    new Set(aa).size === aa.length &&
    new Set(bb).size === bb.length &&
    aa.every((v, i) => v === bb[i])
  );
}
/**
 * Pure composition projection only. Callers must acquire current owner/source
 * authorization for BOTH sources and re-observe both complete list snapshots
 * before and after native reads. This is not a storage or write authorization.
 * A mixed list with no episode target is refused until the source binding can
 * persist independently of targets; a zero-episode series itself is retained.
 */
export function projectMixedQualityGoalList(
  rawRef: unknown,
  initial: OwnedQualityGoalMembership,
  final: OwnedQualityGoalMembership,
  filmObservation: unknown,
  seriesObservation: unknown,
) {
  const ref = mixedQualityGoalReference.safeParse(rawRef);
  if (!ref.success) return { state: "unavailable" } as const;
  const reference = ref.data;
  if (initial.state !== "observed" || !sameMixedGoalMembership(initial, final))
    return { state: "unavailable", reference } as const;
  const snapshot: Known = initial;
  if (!snapshot.films.length || !snapshot.series.length)
    return { state: "mixed-kind", reference } as const;
  if (snapshot.films.length + snapshot.series.length > 25)
    return { state: "limit", reference } as const;
  const films = qualityGoalGroupPreviewOutput.safeParse(filmObservation),
    series = qualityGoalGroupPreviewOutput.safeParse(seriesObservation);
  if (
    !films.success ||
    !series.success ||
    films.data.state !== "observed" ||
    series.data.state !== "observed"
  )
    return { state: "unavailable", reference } as const;
  if (
    films.data.reference.kind !== "radarr-personal-list" ||
    films.data.reference.source !== reference.filmSource ||
    films.data.reference.listId !== reference.listId ||
    series.data.reference.kind !== "sonarr-personal-list" ||
    series.data.reference.source !== reference.seriesSource ||
    series.data.reference.listId !== reference.listId ||
    !series.data.reference.series
  )
    return { state: "unavailable", reference } as const;
  const f = projectQualityGoalGroup(films.data.reference, films.data.targets),
    s = projectQualityGoalGroup(series.data.reference, series.data.targets);
  if (f.state !== "observed" || s.state !== "observed")
    return { state: "unavailable", reference } as const;
  const seriesManifest = series.data.reference.series;
  if (
    !exactIds(
      snapshot.films,
      f.targets.map((t) => (t.target.kind === "film" ? t.target.tmdbId : 0)),
    ) ||
    !exactIds(
      snapshot.series,
      seriesManifest.map((r) => r.tvdbId),
    )
  )
    return { state: "unavailable", reference } as const;
  if (
    reference.series &&
    JSON.stringify(reference.series) !== JSON.stringify(seriesManifest)
  )
    return { state: "changed", reference } as const;
  const targets = [...f.targets, ...s.targets];
  if (targets.length > 25) return { state: "limit", reference } as const;
  return {
    state: "observed",
    reference: { ...reference, series: seriesManifest },
    targets,
    knownCount: targets.length,
  } as const;
}

type ObservedMembership = {
  snapshot: OwnedQualityGoalMembership;
  revision: string;
};
type SingleReference = Extract<
  z.infer<
    typeof import("./private-quality-goal-group.js").qualityGoalGroupReference
  >,
  { kind: "radarr-personal-list" | "sonarr-personal-list" }
>;
type FilteredSnapshot =
  | { state: "observed"; ids: number[]; version: number }
  | { state: "missing" | "empty" | "limit" | "unavailable" | "mixed-kind" };
type MixedObservationPorts = {
  /** All callbacks consult only the current authenticated actor on this exact
   * source. A source change or missing right returns null, never another source. */
  read: (source: string, listId: string) => Promise<ObservedMembership | null>;
  preview: (
    reference: SingleReference,
    expectedRevision: string,
    read: () => Promise<FilteredSnapshot>,
  ) => Promise<unknown>;
  canContinue: () => Promise<boolean>;
};
const revisionPattern = /^[0-9a-f]{64}$/u;
/** Orchestrate four top-level owner/source membership reads plus the native
 * homogeneous previews, each using its own re-read callback. This is still
 * consultative; the caller must pin both source revisions and reauthorize at
 * the durable write/evaluation boundary. No storage or media write occurs. */
export async function observeMixedQualityGoalList(
  raw: unknown,
  ports: MixedObservationPorts,
  expected?: { films: number[]; series: number[] },
) {
  const parsed = mixedQualityGoalReference.safeParse(raw);
  if (!parsed.success) return { state: "unavailable" } as const;
  const reference = parsed.data;
  const unavailable = { state: "unavailable", reference } as const;
  if (!(await ports.canContinue())) return unavailable;
  const firstFilm = await ports.read(reference.filmSource, reference.listId);
  if (
    !firstFilm ||
    !revisionPattern.test(firstFilm.revision) ||
    !(await ports.canContinue())
  )
    return unavailable;
  const firstSeries = await ports.read(
    reference.seriesSource,
    reference.listId,
  );
  if (
    !firstSeries ||
    !revisionPattern.test(firstSeries.revision) ||
    !(await ports.canContinue())
  )
    return unavailable;
  const revisions = { film: firstFilm.revision, series: firstSeries.revision };
  if (
    expected &&
    ["missing", "empty", "limit"].includes(firstFilm.snapshot.state) &&
    firstFilm.snapshot.state === firstSeries.snapshot.state
  )
    return { state: "changed", reference, revisions } as const;
  if (
    firstFilm.snapshot.state !== "observed" ||
    !sameMixedGoalMembership(firstFilm.snapshot, firstSeries.snapshot)
  )
    return unavailable;
  const snapshot = firstFilm.snapshot;
  if (
    expected &&
    (!exactIds(expected.films, snapshot.films) ||
      !exactIds(expected.series, snapshot.series))
  )
    return { state: "changed", reference, revisions } as const;
  if (!snapshot.films.length || !snapshot.series.length)
    return { state: "mixed-kind", reference } as const;
  if (snapshot.films.length + snapshot.series.length > 25)
    return { state: "limit", reference } as const;
  const filter =
    (sourceId: string, expectedRevision: string, kind: "film" | "series") =>
    async (): Promise<FilteredSnapshot> => {
      if (!(await ports.canContinue())) return { state: "unavailable" };
      const current = await ports.read(sourceId, reference.listId);
      if (
        !current ||
        current.revision !== expectedRevision ||
        !sameMixedGoalMembership(snapshot, current.snapshot) ||
        current.snapshot.state !== "observed"
      )
        return { state: "unavailable" };
      return {
        state: "observed",
        ids: kind === "film" ? current.snapshot.films : current.snapshot.series,
        version: current.snapshot.version,
      };
    };
  const film = await ports.preview(
    {
      kind: "radarr-personal-list",
      source: reference.filmSource,
      listId: reference.listId,
    },
    firstFilm.revision,
    filter(reference.filmSource, firstFilm.revision, "film"),
  );
  if (!(await ports.canContinue())) return unavailable;
  const series = await ports.preview(
    {
      kind: "sonarr-personal-list",
      source: reference.seriesSource,
      listId: reference.listId,
      ...(reference.series ? { series: reference.series } : {}),
    },
    firstSeries.revision,
    filter(reference.seriesSource, firstSeries.revision, "series"),
  );
  if (!(await ports.canContinue())) return unavailable;
  const lastFilm = await ports.read(reference.filmSource, reference.listId);
  if (
    !lastFilm ||
    lastFilm.revision !== firstFilm.revision ||
    !sameMixedGoalMembership(snapshot, lastFilm.snapshot)
  )
    return unavailable;
  const lastSeries = await ports.read(reference.seriesSource, reference.listId);
  if (
    !lastSeries ||
    lastSeries.revision !== firstSeries.revision ||
    !sameMixedGoalMembership(snapshot, lastSeries.snapshot) ||
    !(await ports.canContinue())
  )
    return unavailable;
  const checkedSeries = qualityGoalGroupPreviewOutput.safeParse(series);
  if (
    reference.series &&
    checkedSeries.success &&
    checkedSeries.data.state === "changed" &&
    checkedSeries.data.reference.kind === "sonarr-personal-list" &&
    checkedSeries.data.reference.source === reference.seriesSource &&
    checkedSeries.data.reference.listId === reference.listId &&
    JSON.stringify(checkedSeries.data.reference.series) ===
      JSON.stringify(reference.series)
  )
    return { state: "changed", reference, revisions } as const;
  // Both source revisions and complete list membership have been rechecked.
  // On an existing goal, a positively observed empty/oversized native group
  // is a membership change, not partial progress. Unavailability is unknown.
  if (
    expected &&
    checkedSeries.success &&
    ["empty", "limit"].includes(checkedSeries.data.state) &&
    checkedSeries.data.reference.kind === "sonarr-personal-list" &&
    checkedSeries.data.reference.source === reference.seriesSource &&
    checkedSeries.data.reference.listId === reference.listId
  )
    return { state: "changed", reference, revisions } as const;
  const result = projectMixedQualityGoalList(
    reference,
    snapshot,
    lastSeries.snapshot,
    film,
    series,
  );
  if (expected && result.state === "limit")
    return { state: "changed", reference, revisions } as const;
  return result.state === "observed" || result.state === "changed"
    ? { ...result, revisions }
    : result;
}
