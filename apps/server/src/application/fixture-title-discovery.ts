import { z } from "zod";

const id = z.int().positive().max(2_147_483_647);
const year = z.int().min(1800).max(9999);
const title = z.string().trim().min(1).max(160);
const season = z.int().min(0).max(9999);
const kind = z.enum(["sonarr", "radarr"]);
const maxRows = 128;
const maxResults = 20;
const observed = {
  title,
  originalTitle: title.nullish(),
  alternateTitles: z.array(z.object({ title })).max(32).nullish(),
  year: z.union([year, z.literal(0)]).nullish(),
};
const movies = z.array(z.object({ ...observed, tmdbId: id })).max(maxRows);
const series = z
  .array(
    z.object({
      ...observed,
      tvdbId: id,
      seasons: z
        .array(z.object({ seasonNumber: season }))
        .max(128)
        .nullish(),
    }),
  )
  .max(maxRows);

export const fixtureTitleQuery = z.strictObject({
  kind,
  title: z.string().trim().min(2).max(100),
  year: year.optional(),
});

export const fixtureDiscoveredTitle = z.strictObject({
  service: z.enum(["tvdb", "tmdb"]),
  id,
  title,
  originalTitle: title.nullable(),
  year: year.nullable(),
  seasons: z.array(season).max(128).nullable(),
});

type Candidate = z.infer<typeof fixtureDiscoveredTitle>;
type Kind = z.infer<typeof kind>;
type Query = z.infer<typeof fixtureTitleQuery>;
type Row = Candidate & { aliases: string[] };

const normalize = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘ʼ]/gu, "'")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();

function aliases(value: {
  originalTitle?: string | null | undefined;
  alternateTitles?: Array<{ title: string }> | null | undefined;
}) {
  return [
    ...(value.originalTitle ? [value.originalTitle] : []),
    ...(value.alternateTitles ?? []).map(({ title }) => title),
  ];
}

function rowsOf(kind: Kind, payload: unknown): Row[] | null {
  if (kind === "sonarr") {
    const rows = series.safeParse(payload);
    return rows.success
      ? rows.data.map((row) => ({
          service: "tvdb",
          id: row.tvdbId,
          title: row.title,
          originalTitle: row.originalTitle ?? null,
          year: row.year || null,
          seasons: row.seasons
            ? [
                ...new Set(row.seasons.map(({ seasonNumber }) => seasonNumber)),
              ].sort((a, b) => a - b)
            : null,
          aliases: aliases(row),
        }))
      : null;
  }
  const rows = movies.safeParse(payload);
  return rows.success
    ? rows.data.map((row) => ({
        service: "tmdb",
        id: row.tmdbId,
        title: row.title,
        originalTitle: row.originalTitle ?? null,
        year: row.year || null,
        seasons: null,
        aliases: aliases(row),
      }))
    : null;
}

const providerFor = (kind: Kind) => (kind === "sonarr" ? "tvdb" : "tmdb");
function termFor(query: Query) {
  const title = normalize(query.title);
  if (title.length < 2) return null;
  const exact = /^(tmdb|tvdb):([0-9]+)$/u.exec(title);
  if (!exact) return /^(tmdb|tvdb):/u.test(title) ? null : { title };
  const number = id.safeParse(Number(exact[2]));
  return exact[1] === providerFor(query.kind) && number.success
    ? { id: number.data }
    : null;
}

function relevantRows(rows: Row[], query: Query): Row[] {
  const term = termFor(query);
  if (term === null) return [];
  return rows
    .flatMap((row) => {
      if (query.year !== undefined && row.year !== query.year) return [];
      if ("id" in term) return row.id === term.id ? [{ row, score: 0 }] : [];
      const name = normalize(row.title);
      const alternate = row.aliases.map(normalize);
      const score =
        name === term.title
          ? 0
          : alternate.includes(term.title)
            ? 1
            : [name, ...alternate].some((value) => value.includes(term.title))
              ? 2
              : null;
      return score === null ? [] : [{ row, score }];
    })
    .sort(
      (a, b) =>
        a.score - b.score ||
        (b.row.year ?? 0) - (a.row.year ?? 0) ||
        a.row.id - b.row.id,
    )
    .map(({ row }) => row);
}

function candidateOf({
  service,
  id,
  title,
  originalTitle,
  year,
  seasons,
}: Row): Candidate {
  return { service, id, title, originalTitle, year, seasons };
}

/** Project a bounded, already observed fixture reply, never perform lookup I/O.
 * A provider identity is selectable only when unique in the whole reply. */
export function projectFixtureTitleCandidates(raw: unknown, payload: unknown) {
  const query = fixtureTitleQuery.safeParse(raw);
  if (!query.success || termFor(query.data) === null) return null;
  const rows = rowsOf(query.data.kind, payload);
  if (rows === null) return { state: "unavailable" as const };
  const relevant = relevantRows(rows, query.data);
  const counts = new Map<number, number>();
  for (const { id } of rows) counts.set(id, (counts.get(id) ?? 0) + 1);
  const selectable = relevant.filter(({ id }) => counts.get(id) === 1);
  return {
    state: "observed" as const,
    candidates: selectable.map(candidateOf),
    conflicting: relevant.length - selectable.length,
  };
}

export function projectFixtureTitleSearch(raw: unknown, payload: unknown) {
  const report = projectFixtureTitleCandidates(raw, payload);
  if (report?.state !== "observed") return report;
  return {
    ...report,
    candidates: report.candidates.slice(0, maxResults),
    truncated: report.candidates.length > maxResults,
  };
}

/** Re-evaluate the exact candidate against fresh evidence and the same query. */
export function revalidateFixtureTitle(
  raw: unknown,
  selection: unknown,
  payload: unknown,
  allPages = false,
) {
  const query = fixtureTitleQuery.safeParse(raw);
  const requested = fixtureDiscoveredTitle.safeParse(selection);
  if (
    !query.success ||
    termFor(query.data) === null ||
    !requested.success ||
    requested.data.service !== providerFor(query.data.kind)
  )
    return null;
  const rows = rowsOf(query.data.kind, payload);
  if (rows === null) return { state: "unavailable" as const };
  if (rows.filter(({ id }) => id === requested.data.id).length > 1)
    return { state: "conflict" as const };
  const search = allPages
    ? projectFixtureTitleCandidates(query.data, payload)
    : projectFixtureTitleSearch(query.data, payload);
  const exact =
    search?.state === "observed"
      ? search.candidates.find(({ id }) => id === requested.data.id)
      : undefined;
  if (!exact || JSON.stringify(exact) !== JSON.stringify(requested.data))
    return { state: "changed" as const };
  return { state: "selected" as const, candidate: exact };
}

const synopsis = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine((value) => [...value].length <= 500);
const rawSynopsis = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .transform((value) => {
    const characters = [...value];
    return characters.length > 500
      ? characters.slice(0, 499).join("") + "…"
      : value;
  });
const genres = z.array(z.string().trim().min(1).max(64)).max(24);
const status = z.enum([
  "continuing",
  "ended",
  "upcoming",
  "announced",
  "inCinemas",
  "released",
  "deleted",
]);
const runtime = z.int().positive().max(1440);
export const fixtureTitleDetails = z.strictObject({
  synopsis: synopsis.nullable(),
  genres: genres.nullable(),
  status: status.nullable(),
  runtimeMinutes: runtime.nullable(),
});

/** Fields outside this allowlist (images, URLs, etc.) never leave the fixture.
 * Optional fields are independent of identity and of each other's validity. */
export function projectFixtureTitleDetail(
  raw: unknown,
  selection: unknown,
  payload: unknown,
) {
  const match = revalidateFixtureTitle(raw, selection, payload, true);
  if (!match || match.state !== "selected") return match;
  const rows = z
    .array(
      z.object({
        tmdbId: z.unknown().optional(),
        tvdbId: z.unknown().optional(),
        overview: z.unknown().optional(),
        genres: z.unknown().optional(),
        status: z.unknown().optional(),
        runtime: z.unknown().optional(),
      }),
    )
    .max(maxRows)
    .safeParse(payload);
  if (!rows.success) return { state: "unavailable" as const };
  const candidate = match.candidate;
  const row = rows.data.find(
    (row) =>
      (candidate.service === "tvdb" ? row.tvdbId : row.tmdbId) === candidate.id,
  );
  return {
    ...match,
    details: {
      synopsis: rawSynopsis.safeParse(row?.overview).data ?? null,
      genres: genres.safeParse(row?.genres).data ?? null,
      status: status.safeParse(row?.status).data ?? null,
      runtimeMinutes: runtime.safeParse(row?.runtime).data ?? null,
    },
  };
}
