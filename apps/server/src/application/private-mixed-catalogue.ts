import { z } from "zod";
import {
  privateCataloguePageInput,
  privateCataloguePageOutput,
  projectPrivateCataloguePage,
} from "./local-mcp-private-catalogue-page.js";

const sourceId = privateCataloguePageInput.shape.source;
const page = privateCataloguePageInput.shape.page;
const filters = privateCataloguePageInput.pick({
  title: true,
  year: true,
  monitoring: true,
  fileState: true,
});

export const privateMixedCatalogueRequest = filters
  .extend({
    sonarrSource: sourceId,
    radarrSource: sourceId,
    seriesPage: page,
    filmsPage: page,
  })
  .refine(({ sonarrSource, radarrSource }) => sonarrSource !== radarrSource);

export const privateMixedCatalogueOutput = z.strictObject({
  state: z.enum(["observed", "partial", "unavailable"]),
  series: privateCataloguePageOutput,
  films: privateCataloguePageOutput,
});

type Request = z.infer<typeof privateMixedCatalogueRequest>;
type Catalogue = Parameters<typeof projectPrivateCataloguePage>[0];
type Observation<K extends Catalogue["kind"]> =
  | { state: "observed"; catalogue: Extract<Catalogue, { kind: K }> }
  | { state: "unavailable"; reason?: "catalogue-too-large" };

type Selection = Pick<
  Request,
  "title" | "year" | "monitoring" | "fileState" | "seriesPage" | "filmsPage"
>;

/** Projects two separately authorized observations, never a stored snapshot.
 * An unavailable source is not an empty catalogue. Counts describe matching
 * rows per source, not a deduplicated total across instances. */
export function projectPrivateMixedCatalogue(
  selection: Selection,
  sonarr: Observation<"sonarr">,
  radarr: Observation<"radarr">,
) {
  const { seriesPage, filmsPage, ...query } = selection;
  return {
    state:
      sonarr.state === "observed" && radarr.state === "observed"
        ? ("observed" as const)
        : sonarr.state === "observed" || radarr.state === "observed"
          ? ("partial" as const)
          : ("unavailable" as const),
    series:
      sonarr.state === "observed"
        ? projectPrivateCataloguePage(sonarr.catalogue, {
            ...query,
            page: seriesPage,
            includeFileCounts: true,
          })
        : sonarr,
    films:
      radarr.state === "observed"
        ? projectPrivateCataloguePage(radarr.catalogue, {
            ...query,
            page: filmsPage,
            includeFileCounts: true,
          })
        : radarr,
  };
}
