import { describe, expect, it } from "vitest";
import { projectPrivateSonarrCalendar } from "./private-sonarr-calendar.js";
import {
  buildWatchCalendarManifest,
  matchesWatchCalendarBatch,
  matchesPrivateWatchCalendarOutput,
  privateWatchCalendarInput,
  privateWatchCalendarMcpInput,
  privateWatchCalendarOutput,
  projectPrivateWatchCalendar,
  type WatchCalendarManifest,
} from "./private-watch-calendar.js";
import type { SelectedGroupedCalendarObservation } from "./private-grouped-calendar.js";
import type { z } from "zod";
import type { watchEntry } from "./private-library-watch-projection.js";
const sonarr = "arr-00000000-0000-4000-8000-000000000001",
  radarr = "arr-00000000-0000-4000-8000-000000000002";
const q = privateWatchCalendarInput.parse({
  sources: [
    { source: sonarr, kind: "sonarr" },
    { source: radarr, kind: "radarr" },
  ],
  window: { from: "2026-12-29", to: "2027-01-03", includeUnmonitored: true },
  watchStatus: "watched",
});
const raw = (
  seriesId: number,
  tvdbId: number | undefined,
  episodeNumber: number,
) => ({
  seriesId,
  seasonNumber: 1,
  episodeNumber,
  airDateUtc: "2026-12-30T12:00:00Z",
  monitored: true,
  hasFile: false,
  series: { id: seriesId, title: "Same", monitored: true, tvdbId },
});
const movie = (id: number, canonicalId?: number) => ({
  id,
  ...(canonicalId === undefined ? {} : { canonicalId }),
  title: "Same",
  year: 2026,
  monitored: true,
  hasFile: true,
  releaseDates: { digitalOn: "2026-12-31", physicalOn: "2027-01-02" },
});
const sources: SelectedGroupedCalendarObservation[] = [
  {
    source: sonarr,
    kind: "sonarr",
    observation: {
      state: "observed",
      rows: projectPrivateSonarrCalendar(
        [raw(1, 401, 1), raw(1, 401, 2), raw(2, undefined, 1)],
        q.window,
      )!,
    },
  },
  {
    source: radarr,
    kind: "radarr",
    observation: { state: "observed", rows: [movie(1, 401), movie(2)] },
  },
];
type Entry = z.infer<typeof watchEntry>;
function manifest(query = q, observations = sources) {
  return new Map(
    observations.flatMap((s) => {
      const m = buildWatchCalendarManifest(query, s);
      return m ? [[s.source, m] as const] : [];
    }),
  );
}
function batch(
  m: Map<string, WatchCalendarManifest>,
  status: (target: Entry["target"]) => Entry["status"],
): Map<string, Entry[]> {
  return new Map(
    [...m].map(([id, v]) => [
      id,
      v.targets.map((target) => ({
        target,
        status: status(target),
        version: 1,
        updatedAtMs: 1,
      })),
    ]),
  );
}
function check(
  query = q,
  observations = sources,
  m = manifest(query, observations),
  b = batch(m, (t) =>
    t.kind === "episode" && t.episodeNumber === 1
      ? "watched"
      : t.kind === "film"
        ? "watched"
        : "unknown",
  ),
) {
  const out = privateWatchCalendarOutput.parse(
    projectPrivateWatchCalendar(query, observations, m, b),
  );
  expect(matchesPrivateWatchCalendarOutput(out, query)).toBe(true);
  return out;
}
describe("explicit watch calendar", () => {
  it("filters exact episode and film declarations while preserving distinct release types and excluding unidentified rows", () => {
    const out = check();
    expect(out).toMatchObject({
      totalMatches: 3,
      totalCopies: 3,
      watch: {
        scope: "exact-item",
        status: "watched",
        sources: [
          { candidates: 3, unknownIdentity: 1, unknownWatch: 1, matched: 1 },
          { candidates: 4, unknownIdentity: 2, unknownWatch: 0, matched: 2 },
        ],
      },
    });
    expect(
      out.groups
        .filter((g) => g.kind === "episode")
        .map((g) => g.copies[0]!.event),
    ).toMatchObject([{ episodeNumber: 1 }]);
    expect(JSON.stringify(out)).not.toMatch(
      /canonicalId|updatedAtMs|watchStatusVersion/,
    );
  });
  it("series-level mode is explicitly separate from episode-level status", () => {
    const query = privateWatchCalendarInput.parse({
      ...q,
      watchScope: "series-or-film",
      watchStatus: "in-progress",
    });
    const m = manifest(query);
    expect(m.get(sonarr)?.targets).toEqual([
      { kind: "series", canonicalId: 401 },
    ]);
    const out = check(
      query,
      sources,
      m,
      batch(m, (t) => (t.kind === "series" ? "in-progress" : "watched")),
    );
    expect(out.totalMatches).toBe(2);
    expect(out.watch.sources[0]?.matched).toBe(2);
    expect(out.watch.sources[1]?.matched).toBe(0);
  });
  it("unknown watch can match a known canonical item with no declaration, never an unidentified title", () => {
    const query = privateWatchCalendarInput.parse({
      ...q,
      watchStatus: "unknown",
    });
    const m = manifest(query),
      b = new Map(
        [...m].map(([id, v]) => [
          id,
          v.targets.map((target) => ({
            target,
            status: "unknown" as const,
            version: 0,
            updatedAtMs: null,
          })),
        ]),
      );
    const out = check(query, sources, m, b);
    expect(out.totalCopies).toBe(4);
    expect(out.watch.sources.map((r) => r.unknownIdentity)).toEqual([1, 2]);
  });
  it("invalid or reordered batches are refused, unavailable sources are not zero, and coverage is validated", () => {
    const m = manifest(),
      b = batch(m, () => "watched");
    const entries = b.get(sonarr)!;
    expect(
      matchesWatchCalendarBatch([...entries].reverse(), m.get(sonarr)!),
    ).toBe(false);
    expect(
      projectPrivateWatchCalendar(
        q,
        sources,
        m,
        new Map([...b, [sonarr, [...entries].reverse()]]),
      ),
    ).toBeNull();
    const partial = [
      sources[0]!,
      {
        source: radarr,
        kind: "radarr",
        observation: { state: "unavailable" },
      } as const,
    ];
    const out = check(q, partial);
    expect(out).toMatchObject({
      state: "partial",
      watch: {
        sources: [{ matched: 1 }, { candidates: null, unknownWatch: null }],
      },
    });
    expect(
      matchesPrivateWatchCalendarOutput(
        {
          ...out,
          watch: {
            ...out.watch,
            sources: out.watch.sources.map((v, i) =>
              i === 1 ? { ...v, matched: 0 } : v,
            ),
          },
        },
        q,
      ),
    ).toBe(false);
    expect(
      matchesPrivateWatchCalendarOutput(
        { ...out, watch: { ...out.watch, scope: "series-or-film" } },
        q,
      ),
    ).toBe(false);
  });
  it("preserves source bounds and query types without widening local OAuth source limits", () => {
    expect(
      privateWatchCalendarMcpInput.safeParse({
        ...q,
        sources: [
          ...q.sources,
          {
            source: "arr-00000000-0000-4000-8000-000000000003",
            kind: "sonarr",
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      privateWatchCalendarInput.safeParse({ ...q, watchStatus: "guessed" })
        .success,
    ).toBe(false);
    const specials: SelectedGroupedCalendarObservation = {
      source: sonarr,
      kind: "sonarr",
      observation: {
        state: "observed",
        rows: projectPrivateSonarrCalendar([raw(1, 401, 0)], q.window)!,
      },
    };
    expect(buildWatchCalendarManifest(q, specials)).toMatchObject({
      candidates: 1,
      unknownIdentity: 1,
      targets: [],
    });
  });
});
