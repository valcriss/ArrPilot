import { expect, test, vi } from "vitest";
import {
  queryDemoLibrary,
  type DemoSourceResult,
  type DemoWorkCopy,
} from "@arrpilot/core";
import { createDemoLibraryAccess } from "./demo-library-access.js";

const series = { id: 21, title: "Test", year: 2020, monitored: false };
const sources: DemoSourceResult[] = [
  {
    id: "sonarr-main",
    kind: "sonarr",
    status: "available",
    library: { series: [series] },
  },
  {
    id: "sonarr-east",
    kind: "sonarr",
    status: "available",
    library: { series: [series] },
  },
  { id: "sonarr-offline", kind: "sonarr", status: "unavailable" },
  {
    id: "radarr-main",
    kind: "radarr",
    status: "available",
    library: { movies: [] },
  },
];
const evidence: DemoWorkCopy[] = [
  {
    source: "sonarr-main",
    kind: "sonarr",
    media: series,
    canonicalId: 20,
    imdbId: "tt0000001",
  },
  {
    source: "sonarr-east",
    kind: "sonarr",
    media: series,
    canonicalId: 20,
    imdbId: "tt0000002",
  },
];

function fixture() {
  const members = new Map([
    ["limited", new Set(["sonarr-east"])],
    ["all", new Set(sources.map(({ id }) => id))],
    ["none", new Set<string>()],
  ]);
  const readSources = vi.fn<
    (scope: ReadonlySet<string>) => readonly DemoSourceResult[]
  >(() => sources);
  const readEvidence = vi.fn<
    (scope: ReadonlySet<string>) => readonly DemoWorkCopy[]
  >(() => evidence);
  return {
    members,
    readSources,
    readEvidence,
    access: createDemoLibraryAccess({
      getScope: (id) => members.get(id) ?? null,
      readSources,
      readEvidence,
    }),
  };
}

test("unprovisioned or empty grants do not access the fixture cache", async () => {
  const { access, readSources, readEvidence } = fixture();
  expect(await access.libraryFor("unknown")).toBeNull();
  expect(await access.monitoringSummaryFor("unknown")).toBeNull();
  expect(await access.monitoringSummaryFor("none")).toEqual({ sources: [] });
  expect(await access.worksFor("unknown")).toBeNull();
  expect(await access.observationFor("unknown")).toBeNull();
  expect(await access.libraryFor("none")).toEqual({ sources: [] });
  expect(await access.worksFor("none")).toEqual({
    sources: [],
    works: [],
    unresolved: [],
  });
  expect(await access.observationFor("none")).toEqual({
    library: { sources: [] },
    copies: [],
    queues: new Map(),
    collections: new Map(),
  });
  expect(readSources).not.toHaveBeenCalled();
  expect(readEvidence).not.toHaveBeenCalled();
});

test("filters status, explicit queries, legacy tools and conflicts before grouping", async () => {
  const { access, readSources, readEvidence } = fixture();
  const limited = (await access.libraryFor("limited"))!;
  expect(readSources).toHaveBeenLastCalledWith(new Set(["sonarr-east"]));
  expect(limited.sources.map(({ id }) => id)).toEqual(["sonarr-east"]);
  expect(
    queryDemoLibrary(limited, { kind: "sonarr", source: "sonarr-offline" }),
  ).toEqual(queryDemoLibrary(limited, { kind: "sonarr", source: "unknown" }));
  expect(await access.seriesFor("limited")).toBeNull();
  expect(await access.moviesFor("limited")).toBeNull();
  expect(await access.seriesFor("all")).toEqual({ series: [series] });
  expect(await access.moviesFor("all")).toEqual({ movies: [] });
  expect((await access.worksFor("all"))?.unresolved).toHaveLength(2);
  const works = await access.worksFor("limited");
  expect(readEvidence).toHaveBeenLastCalledWith(new Set(["sonarr-east"]));
  expect(works?.unresolved).toEqual([]);
  expect(works?.works[0]?.copies.map(({ source }) => source)).toEqual([
    "sonarr-east",
  ]);
  expect(JSON.stringify(works)).not.toContain("sonarr-offline");
});

test("reevaluates scope on every read even with the same account", async () => {
  const { access, members, readSources } = fixture();
  expect((await access.libraryFor("limited"))?.sources).toHaveLength(1);
  members.get("limited")?.clear();
  expect(await access.libraryFor("limited")).toEqual({ sources: [] });
  expect((await access.worksFor("limited"))?.works).toEqual([]);
  expect(readSources).toHaveBeenCalledOnce();
  members.delete("limited");
  expect(await access.libraryFor("limited")).toBeNull();
});

test("release observations keep native IDs scoped to the matching live Radarr source", async () => {
  const movie = { ...series, hasFile: false };
  const source = (id: string): DemoSourceResult => ({
    id,
    kind: "radarr",
    status: "available",
    library: { movies: [movie] },
  });
  const main = source("radarr-main");
  const hidden = source("radarr-hidden");
  const offline: DemoSourceResult = {
    id: "radarr-offline",
    kind: "radarr",
    status: "unavailable",
  };
  const copy = (id: string, digitalOn: string): DemoWorkCopy => ({
    kind: "radarr",
    source: id,
    media: movie,
    releaseEvidence: { minimum: "released", digitalOn },
  });
  const allowed = copy(main.id, "2026-12-10");
  const collection = { id: "collection-1", title: "Test", members: [] };
  const readCollections = vi.fn(
    () =>
      new Map([
        [main.id, [collection]],
        [hidden.id, [collection]],
        [offline.id, [collection]],
      ]),
  );
  const access = createDemoLibraryAccess({
    getScope: () => new Set([main.id, offline.id]),
    readSources: () => [main, hidden, offline],
    readCollections,
    readQueues: () =>
      new Map([
        [main.id, new Set(["21"])],
        [hidden.id, new Set(["21"])],
        [offline.id, new Set(["21"])],
      ]),
    readEvidence: () => [
      copy(hidden.id, "2026-12-01"),
      copy(offline.id, "2026-12-02"),
      allowed,
    ],
  });
  expect(await access.observationFor("limited")).toEqual({
    library: { sources: [main, offline] },
    copies: [allowed],
    queues: new Map([[main.id, new Set(["21"])]]),
    collections: new Map([[main.id, [collection]]]),
  });
  expect(readCollections).toHaveBeenLastCalledWith(new Set([main.id]));
  expect(JSON.stringify(await access.worksFor("limited"))).not.toContain(
    "releaseEvidence",
  );
});
