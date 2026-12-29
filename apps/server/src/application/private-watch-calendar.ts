import { z } from "zod";
import {
  privateGroupedCalendarInput,
  privateGroupedCalendarMcpInput,
  privateGroupedCalendarOutput,
  matchesPrivateGroupedCalendarOutput,
  projectPrivateGroupedCalendar,
  type SelectedGroupedCalendarObservation,
} from "./private-grouped-calendar.js";
import {
  collectPrivateAgendaSourceEvents,
  privateMixedAgendaInput,
} from "./private-mixed-agenda.js";
import {
  watchEntry,
  watchStatuses,
  watchTarget,
} from "./private-library-watch-projection.js";

const scope = z.enum(["exact-item", "series-or-film"]);
const status = z.enum(watchStatuses);
const watchFields = {
  watchScope: scope.default("exact-item"),
  watchStatus: status,
};
export const privateWatchCalendarInput =
  privateGroupedCalendarInput.safeExtend(watchFields);
export const privateWatchCalendarMcpInput =
  privateGroupedCalendarMcpInput.safeExtend(watchFields);
export type WatchCalendarQuery = z.infer<typeof privateWatchCalendarInput>;
type Target = z.infer<typeof watchTarget>;
type Entry = z.infer<typeof watchEntry>;
const maxTargets = 512,
  count = z.int().min(0).max(1536);
export const watchCalendarBatchOutput = z.strictObject({
  state: z.literal("batch"),
  entries: z.array(watchEntry).max(maxTargets),
});
const keyOf = (t: Target) =>
  JSON.stringify([
    t.kind,
    t.canonicalId,
    "seasonNumber" in t ? t.seasonNumber : -1,
    "episodeNumber" in t ? t.episodeNumber : -1,
  ]);
type Candidate = { canonical: string; target: Target };
export type WatchCalendarManifest = {
  source: string;
  candidates: number;
  unknownIdentity: number;
  identities: readonly Candidate[];
  targets: readonly Target[];
};
/** Only internal canonical keys created by the native agenda are used.
 * Explicitly unknown watch entries are distinct from an unidentified title. */
export function buildWatchCalendarManifest(
  q: WatchCalendarQuery,
  s: SelectedGroupedCalendarObservation,
): WatchCalendarManifest | null {
  const filters = privateMixedAgendaInput.parse({
    window: q.window,
    fileState: q.fileState,
    eventKind: q.eventKind,
    monitoring: q.monitoring,
    page: 1,
  });
  const data = collectPrivateAgendaSourceEvents(filters, s);
  if (data.state !== "observed") return null;
  let unknownIdentity = 0;
  const identities: Candidate[] = [],
    targets = new Map<string, Target>();
  for (const c of data.candidates) {
    const canonical = c.canonical;
    const canonicalId =
      canonical === undefined ? undefined : Number(canonical.split(":")[1]);
    const raw =
      c.event.kind === "movie-release"
        ? { kind: "film", canonicalId }
        : q.watchScope === "series-or-film"
          ? { kind: "series", canonicalId }
          : {
              kind: "episode",
              canonicalId,
              seasonNumber: c.event.seasonNumber,
              episodeNumber: c.event.episodeNumber,
            };
    const parsed = watchTarget.safeParse(raw);
    if (!canonical || !parsed.success) {
      unknownIdentity++;
      continue;
    }
    identities.push({ canonical, target: parsed.data });
    targets.set(keyOf(parsed.data), parsed.data);
  }
  if (targets.size > maxTargets) return null;
  return {
    source: s.source,
    candidates: data.candidates.length,
    unknownIdentity,
    identities,
    targets: [...targets.values()],
  };
}
export function matchesWatchCalendarBatch(
  entries: readonly Entry[],
  manifest: WatchCalendarManifest,
) {
  return (
    entries.length === manifest.targets.length &&
    entries.every((v, i) => keyOf(v.target) === keyOf(manifest.targets[i]!))
  );
}
const sourceCoverage = z.strictObject({
  source: privateGroupedCalendarOutput.shape.sources.element.shape.source,
  state: z.enum(["observed", "unavailable"]),
  candidates: count.nullable(),
  unknownIdentity: count.nullable(),
  unknownWatch: count.nullable(),
  matched: count.nullable(),
});
export const privateWatchCalendarOutput = privateGroupedCalendarOutput.extend({
  watch: z.strictObject({
    basis: z.literal("account-declared-watch-status"),
    scope,
    status,
    sources: z.array(sourceCoverage).min(1).max(4),
  }),
});
type Coverage = z.infer<typeof sourceCoverage>;
export function projectPrivateWatchCalendar(
  q: WatchCalendarQuery,
  sources: readonly SelectedGroupedCalendarObservation[],
  manifests: ReadonlyMap<string, WatchCalendarManifest>,
  batches: ReadonlyMap<string, readonly Entry[]>,
) {
  const keys = new Map<string, ReadonlySet<string>>();
  const coverage: Coverage[] = [];
  const selected: SelectedGroupedCalendarObservation[] = [];
  for (const s of sources) {
    const manifest = manifests.get(s.source),
      entries = batches.get(s.source);
    if (s.observation.state !== "observed" || !manifest || !entries) {
      selected.push({
        source: s.source,
        kind: s.kind,
        observation: { state: "unavailable" },
      });
      coverage.push({
        source: s.source,
        state: "unavailable",
        candidates: null,
        unknownIdentity: null,
        unknownWatch: null,
        matched: null,
      });
      continue;
    }
    if (!matchesWatchCalendarBatch(entries, manifest)) return null;
    const byTarget = new Map(entries.map((v) => [keyOf(v.target), v]));
    const matching = new Set<string>();
    let unknownWatch = 0,
      matched = 0;
    for (const c of manifest.identities) {
      const entry = byTarget.get(keyOf(c.target));
      if (!entry) return null;
      if (entry.status === "unknown") unknownWatch++;
      if (entry.status === q.watchStatus) {
        matching.add(c.canonical);
        matched++;
      }
    }
    keys.set(s.source, matching);
    coverage.push({
      source: s.source,
      state: "observed",
      candidates: manifest.candidates,
      unknownIdentity: manifest.unknownIdentity,
      unknownWatch,
      matched,
    });
    selected.push(s);
  }
  const base = projectPrivateGroupedCalendar(q, selected, keys);
  return base
    ? {
        ...base,
        watch: {
          basis: "account-declared-watch-status" as const,
          scope: q.watchScope,
          status: q.watchStatus,
          sources: coverage,
        },
      }
    : null;
}
export function matchesPrivateWatchCalendarOutput(
  o: z.infer<typeof privateWatchCalendarOutput>,
  q: WatchCalendarQuery,
) {
  return (
    matchesPrivateGroupedCalendarOutput(o, q) &&
    o.watch.scope === q.watchScope &&
    o.watch.status === q.watchStatus &&
    o.watch.sources.length === o.sources.length &&
    o.watch.sources.every((s, i) => {
      const base = o.sources[i]!;
      if (s.source !== base.source || s.state !== base.state) return false;
      if (s.state === "unavailable")
        return [
          s.candidates,
          s.unknownIdentity,
          s.unknownWatch,
          s.matched,
        ].every((n) => n === null);
      if (
        s.candidates === null ||
        s.unknownIdentity === null ||
        s.unknownWatch === null ||
        s.matched === null
      )
        return false;
      const known = s.candidates - s.unknownIdentity;
      return (
        known >= 0 &&
        s.unknownWatch <= known &&
        s.matched <= known &&
        s.matched === base.events &&
        (q.watchStatus !== "unknown" || s.matched === s.unknownWatch)
      );
    })
  );
}
