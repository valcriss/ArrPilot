import { expect, test, vi } from "vitest";
import {
  createPrivateCatalogueSelection,
  projectPrivateCatalogueRows,
} from "./private-arr-catalogue-selection.js";

const source = {
  source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  kind: "sonarr" as const,
};
const profile = { id: 8, name: "Profil privé" };
const folder = { id: 9, path: "/test" };
const permission = {
  signal: new AbortController().signal,
  stillSignedIn: async () => true,
};
const vendor = [
  {
    id: 21,
    tvdbId: 13,
    title: "L’Épreuve",
    year: 2024,
    seasons: [{ seasonNumber: 4 }, { seasonNumber: 0 }],
  },
  { id: 22, tvdbId: 14, title: "L’Épreuve", year: 2025 },
  { id: 23, tvdbId: 0, title: "L’Épreuve en cours", year: 0 },
];

test("local search ranks exact copies, distinguishes missing IDs, and makes no lookup", async () => {
  const rows = projectPrivateCatalogueRows("sonarr", vendor);
  expect(rows?.[0]?.seasons).toEqual([0, 4]);
  const read = vi.fn(async () => ({
    state: "available" as const,
    value: { rows: rows ?? [], references: null },
  }));
  const { search } = createPrivateCatalogueSelection(read);
  expect(
    await search("admin", { ...source, title: "é" }, permission),
  ).toBeNull();
  expect(
    await search(
      "admin",
      { ...source, title: "épreuve", url: "not-an-input" },
      permission,
    ),
  ).toBeNull();
  expect(read).not.toHaveBeenCalled();
  expect(
    await search("admin", { ...source, title: "epreuve" }, permission),
  ).toMatchObject({
    state: "observed",
    rows: [
      { canonicalId: 14, year: 2025 },
      { canonicalId: 13, year: 2024 },
    ],
    unidentified: 1,
  });
  expect(
    await search(
      "admin",
      { ...source, title: "épreuve", year: 2024 },
      permission,
    ),
  ).toMatchObject({
    rows: [{ canonicalId: 13, seasons: [0, 4] }],
    unidentified: 0,
  });
  expect(
    await search("admin", { ...source, title: "absent" }, permission),
  ).toMatchObject({ state: "observed", rows: [] });
  const unavailable = createPrivateCatalogueSelection(async () => ({
    state: "unavailable",
  }));
  expect(
    await unavailable.search(
      "admin",
      { ...source, title: "épreuve" },
      permission,
    ),
  ).toMatchObject({ state: "unavailable" });
  const hidden = createPrivateCatalogueSelection(async () => ({
    state: "draft-changed",
  }));
  expect(
    await hidden.search("admin", { ...source, title: "épreuve" }, permission),
  ).toBeNull();
});

test("exact identities do not match title text, local row IDs, or a foreign namespace", async () => {
  const film = { ...source, kind: "radarr" as const };
  const seriesRows = projectPrivateCatalogueRows("sonarr", [
    ...vendor,
    { id: 13, tvdbId: 99, title: "TVDB:13" },
  ]);
  const filmRows = projectPrivateCatalogueRows("radarr", [
    { id: 101, tmdbId: 13, title: "L’Épreuve", year: 2024 },
  ]);
  const read = vi.fn(async (_actor: string, _source: string, kind: string) => ({
    state: "available" as const,
    value: {
      rows: (kind === "sonarr" ? seriesRows : filmRows) ?? [],
      references: null,
    },
  }));
  const { search } = createPrivateCatalogueSelection(read);

  for (const [target, title] of [
    [source, "tmdb:13"],
    [film, "tvdb:13"],
    [source, "tvdb:0"],
    [source, "tvdb:0013"],
    [source, "tvdb:13 series"],
    [source, "tvdb:2147483648"],
    [source, "tvdb:١٣"],
  ] as const)
    expect(await search("admin", { ...target, title }, permission)).toBeNull();
  expect(read).not.toHaveBeenCalled();

  expect(
    await search("admin", { ...source, title: " TVDB:13 " }, permission),
  ).toMatchObject({
    state: "observed",
    rows: [{ provider: "tvdb", canonicalId: 13, nativeId: 21 }],
    unidentified: 0,
    truncated: false,
  });
  expect(
    await search("admin", { ...film, title: "tmdb:13" }, permission),
  ).toMatchObject({
    state: "observed",
    rows: [{ provider: "tmdb", canonicalId: 13, nativeId: 101 }],
  });
  expect(
    await search(
      "admin",
      { ...source, title: "tvdb:13", year: 2025 },
      permission,
    ),
  ).toMatchObject({
    state: "observed",
    rows: [],
  });
  expect(
    await search("admin", { ...source, title: "tvdb:21" }, permission),
  ).toMatchObject({
    state: "observed",
    rows: [],
  });
});

test("only an unchanged exact library copy and current references form a preview", async () => {
  const rows = projectPrivateCatalogueRows("sonarr", vendor) ?? [];
  const selected = rows[0]!;
  const references = {
    ...source,
    profiles: { state: "available" as const, rows: [profile] },
    folders: { state: "available" as const, rows: [folder] },
  };
  const make = (current = rows) =>
    createPrivateCatalogueSelection(async () => ({
      state: "available",
      value: { rows: current, references },
    }));
  const input = { ...source, profile, folder, selected };
  expect(await make().preview("admin", input, permission)).toMatchObject({
    state: "present",
    copy: selected,
    mode: "read-only",
    destination: { state: "confirmed" },
  });
  expect(
    await make().preview(
      "admin",
      { ...input, profile: { ...profile, name: "ancien" } },
      permission,
    ),
  ).toMatchObject({
    destination: { state: "needs-review", profile: { state: "changed" } },
  });
  expect(
    await make().preview(
      "admin",
      { ...input, selected: { ...selected, year: 2025 } },
      permission,
    ),
  ).toMatchObject({ state: "changed" });
  expect(
    await make([...rows, { ...selected, nativeId: 54 }]).preview(
      "admin",
      input,
      permission,
    ),
  ).toMatchObject({ state: "conflict" });
  expect(
    await make().preview(
      "admin",
      { ...input, selected: { ...selected, provider: "tmdb" } },
      permission,
    ),
  ).toBeNull();
  expect(
    projectPrivateCatalogueRows("radarr", [
      { id: 2, tmdbId: 75, title: "Autre film", path: "not surfaced" },
    ]),
  ).toEqual([
    {
      nativeId: 2,
      canonicalId: 75,
      provider: "tmdb",
      title: "Autre film",
      year: null,
      seasons: null,
    },
  ]);
  expect(projectPrivateCatalogueRows("sonarr", [{ id: 2 }])).toBeNull();
});
