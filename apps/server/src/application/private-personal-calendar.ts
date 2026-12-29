import { z } from "zod";
import {
  privateMixedAgendaRequest,
  privateMixedAgendaOutput,
  matchesPrivateMixedAgendaOutput,
  projectPrivateMixedAgenda,
} from "./private-mixed-agenda.js";
import {
  privateSonarrCalendarCanonicalSeries,
  type PrivateSonarrCalendarRow,
} from "./private-sonarr-calendar.js";

export const maxPersonalCalendarListItems = 100;
const ref = z.strictObject({
  kind: z.enum(["film", "series"]),
  canonicalId: z.int().min(1).max(2147483647),
});
type Ref = z.infer<typeof ref>;
export const privatePersonalCalendarInput =
  privateMixedAgendaRequest.safeExtend({ listId: z.uuidv4() });
type Query = z.infer<typeof privatePersonalCalendarInput>;
export type PersonalCalendarManifest = Readonly<{
  id: string;
  version: number;
  kind: "favorites" | "watch-later" | "custom";
  references: readonly Ref[];
}>;
export const privatePersonalCalendarOutput = z.strictObject({
  basis: z.literal("selected-visible-list-canonical-identity-only"),
  list: z.strictObject({
    id: z.uuidv4(),
    version: z.int().min(1).max(2147483647),
    kind: z.enum(["favorites", "watch-later", "custom"]),
    items: z.int().min(0).max(maxPersonalCalendarListItems),
  }),
  unidentifiedSourceRows: z.strictObject({
    sonarr: z.int().nonnegative().nullable(),
    radarr: z.int().nonnegative().nullable(),
  }),
  agenda: privateMixedAgendaOutput,
});

const key = (r: Ref) => r.kind + ":" + r.canonicalId;

type Sonarr = Parameters<typeof projectPrivateMixedAgenda>[1];
type Radarr = Parameters<typeof projectPrivateMixedAgenda>[2];
type Movie = Extract<Radarr, { state: "observed" }>["rows"][number] & {
  canonicalId?: number;
};
type PersonalRadarr =
  { state: "observed"; rows: readonly Movie[] } | { state: "unavailable" };
function canonicalFilm(row: Movie) {
  const valid = ref.safeParse({ kind: "film", canonicalId: row.canonicalId });
  return valid.success ? valid.data : undefined;
}
function canonicalSeries(row: PrivateSonarrCalendarRow) {
  const canonicalId = privateSonarrCalendarCanonicalSeries(row);
  return canonicalId === undefined
    ? undefined
    : { kind: "series" as const, canonicalId };
}

export function projectPrivatePersonalCalendar(
  query: Query,
  manifest: PersonalCalendarManifest,
  sonarr: Sonarr,
  radarr: PersonalRadarr,
) {
  if (query.listId !== manifest.id) return null;
  const selected = new Set(manifest.references.map(key));
  const unknown = {
    sonarr: sonarr.state === "observed" ? 0 : null,
    radarr: radarr.state === "observed" ? 0 : null,
  };
  const filter = <T>(
    source:
      { state: "observed"; rows: readonly T[] } | { state: "unavailable" },
    kind: "sonarr" | "radarr",
    identity: (row: T) => Ref | undefined,
  ) => {
    if (source.state === "unavailable") return source;
    return {
      state: "observed" as const,
      rows: source.rows.filter((row) => {
        const id = identity(row);
        if (id === undefined) {
          unknown[kind]!++;
          return false;
        }
        return selected.has(key(id));
      }),
    };
  };
  return {
    basis: "selected-visible-list-canonical-identity-only" as const,
    list: {
      id: manifest.id,
      version: manifest.version,
      kind: manifest.kind,
      items: manifest.references.length,
    },
    unidentifiedSourceRows: unknown,
    agenda: projectPrivateMixedAgenda(
      query,
      filter(sonarr, "sonarr", canonicalSeries),
      filter<Movie>(radarr, "radarr", canonicalFilm),
    ),
  };
}

export function matchesPrivatePersonalCalendar(
  out: z.infer<typeof privatePersonalCalendarOutput>,
  query: Query,
) {
  return (
    out.list.id === query.listId &&
    (out.unidentifiedSourceRows.sonarr === null) ===
      (out.agenda.sources.sonarr === "unavailable") &&
    (out.unidentifiedSourceRows.radarr === null) ===
      (out.agenda.sources.radarr === "unavailable") &&
    matchesPrivateMixedAgendaOutput(out.agenda, query)
  );
}
