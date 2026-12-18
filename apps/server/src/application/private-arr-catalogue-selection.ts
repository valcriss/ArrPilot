import { z } from "zod";
import { fixtureSourceReferencesSchema } from "./arr-default-references.js";
import {
  createFixtureDestinationPreview,
  fixtureDestinationChoiceSchema,
  fixtureDestinationPreviewSchema,
} from "./fixture-destination-preview.js";
import type { createPrivateArrDraftCatalogueEvidence } from "./private-arr-draft-inspection.js";

const native = z.int().positive().max(2_147_483_647);
const title = z.string().trim().min(1).max(160);
const year = z.int().min(1800).max(9999);
const season = z.int().min(0).max(9999);
const source = fixtureSourceReferencesSchema.pick({ source: true, kind: true });
const seasons = z.array(season).max(128).nullable();
const candidate = z.strictObject({
  nativeId: native,
  provider: z.enum(["tvdb", "tmdb"]),
  canonicalId: native,
  title,
  year: year.nullable(),
  seasons,
});
const maxResults = 20;
export const privateCatalogueSearchInput = source.extend({
  title: z.string().trim().min(2).max(100),
  year: year.optional(),
});
export const privateCatalogueSearchResult = z.discriminatedUnion("state", [
  source.extend({ state: z.literal("unavailable") }),
  source.extend({
    state: z.literal("observed"),
    rows: z.array(candidate).max(maxResults),
    truncated: z.boolean(),
    unidentified: z.int().min(0).max(128),
  }),
]);
export const privateCatalogueSelectionInput =
  fixtureDestinationChoiceSchema.extend({
    selected: candidate,
  });
export const privateCatalogueSelectionResult = z.discriminatedUnion("state", [
  source.extend({ state: z.enum(["changed", "conflict", "unavailable"]) }),
  source.extend({
    state: z.literal("present"),
    copy: candidate,
    destination: fixtureDestinationPreviewSchema,
    mode: z.literal("read-only"),
  }),
]);

const mediaShape = {
  id: native,
  title,
  // Arr can report zero when the year is unknown.
  year: z.union([year, z.literal(0)]).nullish(),
};
const sonarr = z
  .array(
    z.object({
      ...mediaShape,
      tvdbId: z.union([native, z.literal(0)]).nullish(),
      seasons: z
        .array(z.object({ seasonNumber: season }))
        .max(128)
        .nullish(),
    }),
  )
  .max(128);
const radarr = z
  .array(
    z.object({
      ...mediaShape,
      tmdbId: z.union([native, z.literal(0)]).nullish(),
    }),
  )
  .max(128);

type Row = Omit<z.infer<typeof candidate>, "canonicalId"> & {
  canonicalId: number | null;
};
export function projectPrivateCatalogueRows(
  kind: "sonarr" | "radarr",
  value: unknown,
): Row[] | null {
  if (kind === "sonarr") {
    const data = sonarr.safeParse(value);
    return data.success
      ? data.data.map((row) => ({
          nativeId: row.id,
          provider: "tvdb",
          canonicalId: row.tvdbId || null,
          title: row.title,
          year: row.year || null,
          seasons:
            row.seasons == null
              ? null
              : [
                  ...new Set(
                    row.seasons.map(({ seasonNumber }) => seasonNumber),
                  ),
                ].sort((a, b) => a - b),
        }))
      : null;
  }
  const data = radarr.safeParse(value);
  return data.success
    ? data.data.map((row) => ({
        nativeId: row.id,
        provider: "tmdb",
        canonicalId: row.tmdbId || null,
        title: row.title,
        year: row.year || null,
        seasons: null,
      }))
    : null;
}

function searchable(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
}

// Explicit identifiers never fall back to a title substring. The source
// determines the namespace, so equal numbers in TVDB and TMDB cannot match.
function parseCatalogueTerm(input: string, kind: "sonarr" | "radarr") {
  if (/^(tvdb|tmdb):/iu.test(input)) {
    const exact = /^(tvdb|tmdb):([1-9][0-9]{0,9})$/iu.exec(input);
    if (
      !exact ||
      exact[1]?.toLowerCase() !== (kind === "sonarr" ? "tvdb" : "tmdb")
    )
      return null;
    const id = native.safeParse(Number(exact[2]));
    return id.success ? { exact: id.data } : null;
  }
  const title = searchable(input);
  return title.length >= 2 ? { title } : null;
}

type Read = ReturnType<typeof createPrivateArrDraftCatalogueEvidence>;
type Permission = Parameters<Read>[3];
type Search = z.infer<typeof privateCatalogueSearchResult>;
type Selection = z.infer<typeof privateCatalogueSelectionResult>;
/** Search only the bounded local library observation, not an external
 * metadata provider. Invalid or incomplete input never asserts absence. */
export function createPrivateCatalogueSelection(read: Read) {
  async function search(
    actor: string,
    raw: unknown,
    permission: Permission,
  ): Promise<Search | null> {
    const input = privateCatalogueSearchInput.safeParse(raw);
    if (!input.success) return null;
    const { source, kind, title, year } = input.data;
    const q = parseCatalogueTerm(title, kind);
    if (!q) return null;
    const current = await read(actor, source, kind, permission);
    if (current.state === "unavailable")
      return { source, kind, state: "unavailable" };
    if (current.state !== "available") return null;
    const matching = current.value.rows
      .flatMap((row) => {
        if (year !== undefined && row.year !== year) return [];
        if (q.exact !== undefined)
          return row.canonicalId === q.exact ? [{ row, score: 0 }] : [];
        const match = searchable(row.title);
        return match.includes(q.title)
          ? [
              {
                row,
                score:
                  match === q.title ? 0 : match.startsWith(q.title) ? 1 : 2,
              },
            ]
          : [];
      })
      .sort(
        (a, b) =>
          a.score - b.score ||
          (b.row.year ?? 0) - (a.row.year ?? 0) ||
          a.row.nativeId - b.row.nativeId,
      );
    const identified = matching.flatMap(({ row }) =>
      row.canonicalId === null
        ? []
        : [{ ...row, canonicalId: row.canonicalId }],
    );
    return {
      source,
      kind,
      state: "observed",
      rows: identified.slice(0, maxResults),
      truncated: identified.length > maxResults,
      unidentified: matching.length - identified.length,
    };
  }
  async function preview(
    actor: string,
    raw: unknown,
    permission: Permission,
  ): Promise<Selection | null> {
    const input = privateCatalogueSelectionInput.safeParse(raw);
    if (!input.success) return null;
    const { selected, ...choice } = input.data;
    const { source, kind } = choice;
    if (selected.provider !== (kind === "sonarr" ? "tvdb" : "tmdb"))
      return null;
    const current = await read(actor, source, kind, permission, true);
    if (current.state === "unavailable")
      return { source, kind, state: "unavailable" };
    if (current.state !== "available") return null;
    const copies = current.value.rows.filter(
      (row) => row.canonicalId === selected.canonicalId,
    );
    if (
      copies.length > 1 ||
      current.value.rows.filter((row) => row.nativeId === selected.nativeId)
        .length > 1
    )
      return { source, kind, state: "conflict" };
    const exact = candidate.safeParse(copies[0]);
    if (
      !exact.success ||
      JSON.stringify(exact.data) !== JSON.stringify(selected)
    )
      return { source, kind, state: "changed" };
    const destination = await createFixtureDestinationPreview(
      async () => current.value.references,
    )(actor, choice);
    if (destination === null) return { source, kind, state: "unavailable" };
    return {
      source,
      kind,
      state: "present",
      copy: exact.data,
      destination,
      mode: "read-only",
    };
  }
  return { search, preview };
}
