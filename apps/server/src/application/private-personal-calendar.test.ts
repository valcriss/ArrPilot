import { describe, expect, it } from "vitest";
import {
  matchesPrivatePersonalCalendar,
  privatePersonalCalendarInput,
  privatePersonalCalendarOutput,
  projectPrivatePersonalCalendar,
  type PersonalCalendarManifest,
} from "./private-personal-calendar.js";
import {
  collectPersonalCalendarManifest,
  samePersonalCalendarManifest,
} from "./private-personal-calendar-manifest.js";
import { projectPrivateSonarrCalendar } from "./private-sonarr-calendar.js";
import type { libraryListOutput } from "./private-library-lists.js";
import type { z } from "zod";

const listId = "00000000-0000-4000-8000-000000000001";
const sonarrSource = "arr-00000000-0000-4000-8000-000000000002";
const radarrSource = "arr-00000000-0000-4000-8000-000000000003";
const query = privatePersonalCalendarInput.parse({
  listId,
  sonarrSource,
  radarrSource,
  window: { from: "2026-12-29", to: "2027-01-03" },
  includeStatistics: true,
});
const manifest: PersonalCalendarManifest = {
  id: listId,
  version: 3,
  kind: "favorites",
  references: [
    { kind: "series", canonicalId: 7 },
    { kind: "film", canonicalId: 7 },
  ],
};
const episode = (id: number, tvdbId?: number) => ({
  seriesId: id,
  seasonNumber: 1,
  episodeNumber: 1,
  airDateUtc: "2026-12-30T12:00:00Z",
  hasFile: false,
  monitored: true,
  series: { id, title: "Same title", monitored: true, tvdbId },
});
const movie = (canonicalId?: number) => ({
  title: "Same title",
  year: 2026,
  hasFile: false,
  monitored: true,
  ...(canonicalId === undefined ? {} : { canonicalId }),
  releaseDates: { digitalOn: "2026-12-31" },
});
const observed = <T>(...rows: T[]) => ({ state: "observed" as const, rows });

describe("personal calendar exact selected list", () => {
  it("uses explicit identities, never a matching title, and masks unknown identities", () => {
    const episodes = projectPrivateSonarrCalendar(
      [episode(1, 7), episode(2, 8), episode(3)],
      query.window,
    )!;
    const out = projectPrivatePersonalCalendar(
      query,
      manifest,
      observed(...episodes),
      observed(movie(7), movie(8), movie()),
    );
    expect(out).toMatchObject({
      list: { id: listId, items: 2, version: 3 },
      unidentifiedSourceRows: { sonarr: 1, radarr: 1 },
      agenda: {
        totalMatches: 2,
        state: "observed",
        rows: [{ kind: "episode" }, { kind: "movie-release" }],
      },
    });
    const parsed = privatePersonalCalendarOutput.parse(out);
    expect(matchesPrivatePersonalCalendar(parsed, query)).toBe(true);
    expect(JSON.stringify(parsed)).not.toMatch(
      /canonicalId|seriesId|tvdbId|recipients/,
    );
  });
  it("keeps unavailable source distinct and does not cross the media-kind boundary", () => {
    const out = projectPrivatePersonalCalendar(
      query,
      { ...manifest, references: [{ kind: "series", canonicalId: 7 }] },
      { state: "unavailable" },
      observed(movie(7)),
    );
    expect(out).toMatchObject({
      unidentifiedSourceRows: { sonarr: null, radarr: 0 },
      agenda: { state: "partial", totalMatches: 0 },
    });
    expect(
      projectPrivatePersonalCalendar(
        query,
        { ...manifest, id: sonarrSource },
        { state: "unavailable" },
        observed(),
      ),
    ).toBeNull();
  });
  it("filters by list before event paging and computes filtered statistics", () => {
    const episodes = projectPrivateSonarrCalendar(
      Array.from({ length: 42 }, (_, i) => episode(i + 1, i < 21 ? 9 : 7)),
      query.window,
    )!;
    const out = projectPrivatePersonalCalendar(
      { ...query, page: 2 },
      manifest,
      observed(...episodes),
      observed(),
    );
    expect(out?.agenda).toMatchObject({
      totalMatches: 21,
      page: 2,
      rows: [{ kind: "episode" }],
      nextPage: null,
    });
  });
});

type ListOutput = z.infer<typeof libraryListOutput>;
function listPage(page: number, total = 21, version = 3): ListOutput {
  const count = Math.max(0, Math.min(20, total - (page - 1) * 20));
  return {
    state: "visible",
    page,
    total,
    nextPage: page * 20 < total ? page + 1 : null,
    list: {
      id: listId,
      name: "Private list",
      kind: "favorites",
      version,
      createdAtMs: 1,
      updatedAtMs: 2,
      owned: false,
      canEdit: false,
      itemCount: total,
      shared: true,
    },
    items: Array.from({ length: count }, (_, i) => ({
      kind: "film",
      canonicalId: (page - 1) * 20 + i + 1,
      title: "Private title",
      position: (page - 1) * 20 + i + 1,
      addedAtMs: 2,
    })),
    recipients: [],
  };
}
describe("bounded current visible list manifest", () => {
  const read = (readPage: (page: number) => Promise<ListOutput>) =>
    collectPersonalCalendarManifest(
      sonarrSource,
      listId,
      readPage,
      AbortSignal.timeout(1000),
    );
  it("reads exact complete shared visible list without copying titles", async () => {
    const exact = await read(async (p) => listPage(p));
    expect(exact?.references).toHaveLength(21);
    expect(JSON.stringify(exact)).not.toContain("Private");
    expect(samePersonalCalendarManifest(exact!, exact!)).toBe(true);
    expect(
      samePersonalCalendarManifest(exact!, { ...exact!, version: 4 }),
    ).toBe(false);
  });
  it("fails closed on version changes, excess items and nonvisible lists", async () => {
    expect(await read(async (p) => listPage(p, 21, p + 2))).toBeNull();
    expect(await read(async (p) => listPage(p, 101))).toBeNull();
    expect(await read(async () => ({ state: "not-visible" }))).toBeNull();
  });
  it("rejects duplicated canonical identities across pages and bad ordering", async () => {
    expect(
      await read(async (p) => {
        const v = listPage(p);
        if (v.state === "visible" && p === 2) v.items[0]!.canonicalId = 1;
        return v;
      }),
    ).toBeNull();
    expect(
      await read(async (p) => {
        const v = listPage(p);
        if (v.state === "visible" && p === 2) v.items[0]!.position = 1;
        return v;
      }),
    ).toBeNull();
  });
});
