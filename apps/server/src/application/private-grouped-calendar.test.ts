import { describe, expect, it } from "vitest";
import { projectPrivateSonarrCalendar } from "./private-sonarr-calendar.js";
import {
  matchesPrivateGroupedCalendarOutput,
  privateGroupedCalendarInput,
  privateGroupedCalendarMcpInput,
  privateGroupedCalendarOutput,
  projectPrivateGroupedCalendar,
  type SelectedGroupedCalendarObservation,
} from "./private-grouped-calendar.js";
const ids = Array.from(
  { length: 5 },
  (_, i) => "arr-00000000-0000-4000-8000-00000000000" + (i + 1),
);
const sources = [
  { source: ids[0]!, kind: "sonarr" },
  { source: ids[1]!, kind: "sonarr" },
  { source: ids[2]!, kind: "radarr" },
  { source: ids[3]!, kind: "radarr" },
] as const;
const q = privateGroupedCalendarInput.parse({
  sources,
  window: { from: "2026-12-29", to: "2027-01-03", includeUnmonitored: true },
});
const s = (
  source: string,
  seriesId: number,
  tvdbId?: number,
  airDateUtc = "2026-12-30T12:00:00Z",
  monitored = true,
): SelectedGroupedCalendarObservation => ({
  source,
  kind: "sonarr",
  observation: {
    state: "observed",
    rows: projectPrivateSonarrCalendar(
      [
        {
          seriesId,
          seasonNumber: 1,
          episodeNumber: 1,
          airDateUtc,
          hasFile: false,
          monitored,
          series: { id: seriesId, title: "Same title", monitored, tvdbId },
        },
      ],
      q.window,
    )!,
  },
});
const movie = (id: number, canonicalId?: number, digitalOn = "2026-12-31") => ({
  id,
  ...(canonicalId === undefined ? {} : { canonicalId }),
  title: "Same title",
  year: 2026,
  monitored: true,
  hasFile: true,
  releaseDates: { digitalOn, physicalOn: "2027-01-02" },
});
const r = (
  source: string,
  ...rows: ReturnType<typeof movie>[]
): SelectedGroupedCalendarObservation => ({
  source,
  kind: "radarr",
  observation: { state: "observed", rows },
});
const un = (
  source: string,
  kind: "sonarr" | "radarr",
): SelectedGroupedCalendarObservation => ({
  source,
  kind,
  observation: { state: "unavailable" },
});
const check = (
  out: NonNullable<ReturnType<typeof projectPrivateGroupedCalendar>>,
  query = q,
) => {
  const parsed = privateGroupedCalendarOutput.parse(out);
  expect(matchesPrivateGroupedCalendarOutput(parsed, query)).toBe(true);
  return parsed;
};
describe("cross-instance declared calendar", () => {
  it("groups exact identities across instances, preserves each copy date and release type, and never leaks keys", () => {
    const out = check(
      projectPrivateGroupedCalendar(q, [
        s(ids[0]!, 9, 401),
        s(ids[1]!, 22, 401, "2026-12-31T12:00:00Z"),
        r(ids[2]!, movie(41, 401)),
        r(ids[3]!, movie(74, 401, "2027-01-01")),
      ])!,
    );
    expect(out).toMatchObject({
      state: "observed",
      totalMatches: 3,
      totalCopies: 6,
      sourceOnlyGroups: 0,
    });
    expect(
      out.groups.map((g) => [g.kind, g.dateConsistency, g.copies.length]),
    ).toEqual([
      ["episode", "different-declared-dates", 2],
      ["movie-release", "different-declared-dates", 2],
      ["movie-release", "same-declared-date", 2],
    ]);
    expect(out.groups[0]!.copies.map((c) => c.event.day)).toEqual([
      "2026-12-30",
      "2026-12-31",
    ]);
    expect(JSON.stringify(out)).not.toMatch(
      /canonicalId|tvdbId|seriesId|film:401|series:401/,
    );
  });
  it("does not match equal titles with unknown or different canonical IDs, nor merge an ambiguous source key", () => {
    const out = check(
      projectPrivateGroupedCalendar(q, [
        s(ids[0]!, 9),
        s(ids[1]!, 9, 401),
        r(ids[2]!, movie(1, 401), movie(2, 401)),
        r(ids[3]!, movie(7, 401)),
      ])!,
    );
    expect(out.totalMatches).toBe(8);
    expect(out.sourceOnlyGroups).toBe(7);
    expect(out.groups.every((g) => g.copies.length === 1)).toBe(true);
  });
  it("keeps unavailable coverage distinct, filters copies before grouping and denies mismatched source order", () => {
    const query = privateGroupedCalendarInput.parse({
      ...q,
      monitoring: "monitored",
      fileState: "reported",
      eventKind: "digitalOn",
    });
    const obs = [
      s(ids[0]!, 9, 9),
      un(ids[1]!, "sonarr"),
      r(ids[2]!, movie(1, 9)),
      r(ids[3]!, movie(2, 9)),
    ];
    const out = check(projectPrivateGroupedCalendar(query, obs)!, query);
    expect(out).toMatchObject({
      state: "partial",
      totalCopies: 2,
      totalMatches: 1,
      sources: [{ events: 0 }, { events: null }, { events: 1 }, { events: 1 }],
    });
    expect(projectPrivateGroupedCalendar(query, [...obs].reverse())).toBeNull();
    expect(
      check(
        projectPrivateGroupedCalendar(
          q,
          sources.map((x) => un(x.source, x.kind)),
        )!,
      ).state,
    ).toBe("unavailable");
  });
  it("pages after deduplication and rejects malformed coverage, dates or duplicate source copies", () => {
    const query = privateGroupedCalendarInput.parse({ ...q, page: 2 });
    const rows = Array.from({ length: 22 }, (_, i) => movie(i + 1, i + 1));
    const out = check(
      projectPrivateGroupedCalendar(query, [
        un(ids[0]!, "sonarr"),
        un(ids[1]!, "sonarr"),
        r(ids[2]!, ...rows),
        r(ids[3]!, ...rows),
      ])!,
      query,
    );
    expect(out).toMatchObject({
      totalMatches: 44,
      totalCopies: 88,
      page: 2,
      nextPage: 3,
      groups: Array.from({ length: 20 }, () => expect.any(Object)),
    });
    expect(
      matchesPrivateGroupedCalendarOutput({ ...out, totalCopies: 1 }, query),
    ).toBe(false);
    const group = out.groups[0]!;
    expect(
      matchesPrivateGroupedCalendarOutput(
        {
          ...out,
          groups: [
            { ...group, copies: [group.copies[0]!, group.copies[0]!] },
            ...out.groups.slice(1),
          ],
        },
        query,
      ),
    ).toBe(false);
    expect(
      matchesPrivateGroupedCalendarOutput(
        {
          ...out,
          groups: [
            { ...group, dateConsistency: "different-declared-dates" },
            ...out.groups.slice(1),
          ],
        },
        query,
      ),
    ).toBe(false);
  });
  it("rejects output that invents coverage, a source-only merge, filters or a copied date", () => {
    const out = check(
      projectPrivateGroupedCalendar(q, [
        s(ids[0]!, 9, 401),
        s(ids[1]!, 9, 401),
        r(ids[2]!, movie(1)),
        un(ids[3]!, "radarr"),
      ])!,
    );
    expect(
      matchesPrivateGroupedCalendarOutput({ ...out, state: "observed" }, q),
    ).toBe(false);
    expect(
      matchesPrivateGroupedCalendarOutput(
        {
          ...out,
          sources: out.sources.map((v, i) =>
            i === 3 ? { ...v, events: 0 } : v,
          ),
        },
        q,
      ),
    ).toBe(false);
    const group = out.groups[0]!;
    expect(
      matchesPrivateGroupedCalendarOutput(
        {
          ...out,
          groups: [
            { ...group, identity: "source-only" },
            ...out.groups.slice(1),
          ],
        },
        q,
      ),
    ).toBe(false);
    expect(
      matchesPrivateGroupedCalendarOutput(
        {
          ...out,
          groups: [{ ...group, day: "2026-12-29" }, ...out.groups.slice(1)],
        },
        q,
      ),
    ).toBe(false);
    expect(
      matchesPrivateGroupedCalendarOutput(
        {
          ...out,
          groups: [
            {
              ...group,
              copies: [
                { ...group.copies[0]!, source: ids[3]! },
                group.copies[1]!,
              ],
            },
            ...out.groups.slice(1),
          ],
        },
        q,
      ),
    ).toBe(false);
    const reportOnly = privateGroupedCalendarInput.parse({
      ...q,
      fileState: "reported",
    });
    expect(matchesPrivateGroupedCalendarOutput(out, reportOnly)).toBe(false);
    expect(
      matchesPrivateGroupedCalendarOutput({ ...out, sourceOnlyGroups: 0 }, q),
    ).toBe(false);
  });
  it("validates source count, uniqueness, monitoring and no extra selection fields", () => {
    expect(privateGroupedCalendarMcpInput.safeParse(q).success).toBe(false);
    expect(
      privateGroupedCalendarMcpInput.safeParse({
        ...q,
        sources: sources.slice(0, 2),
      }).success,
    ).toBe(true);
    expect(
      privateGroupedCalendarInput.safeParse({
        ...q,
        sources: [...sources, { source: ids[4], kind: "radarr" }],
      }).success,
    ).toBe(false);
    expect(
      privateGroupedCalendarInput.safeParse({
        ...q,
        sources: [sources[0], sources[0]],
      }).success,
    ).toBe(false);
    expect(
      privateGroupedCalendarInput.safeParse({
        ...q,
        monitoring: "unknown",
        window: { ...q.window, includeUnmonitored: false },
      }).success,
    ).toBe(false);
    expect(
      privateGroupedCalendarInput.safeParse({
        ...q,
        sources: [{ ...sources[0], url: "https://bad.invalid" }],
      }).success,
    ).toBe(false);
  });
});
