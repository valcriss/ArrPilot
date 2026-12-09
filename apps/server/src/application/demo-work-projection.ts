import {
  readDemoMoviesResult,
  readDemoSeriesResult,
  readDemoWorkEvidence,
  type DemoWorkCopy,
} from "@arrpilot/core";

export function projectDemoSonarrWorks(source: string, value: unknown) {
  if (!Array.isArray(value)) return null;
  const catalogue = readDemoSeriesResult({ series: value });
  if (catalogue === null) return null;
  const copies: DemoWorkCopy[] = catalogue.series.map((media, index) => ({
    ...readDemoWorkEvidence("sonarr", value[index]),
    kind: "sonarr",
    source,
    media,
  }));
  return { catalogue, copies };
}

export function projectDemoRadarrWorks(source: string, value: unknown) {
  if (!Array.isArray(value)) return null;
  const catalogue = readDemoMoviesResult({ movies: value });
  if (catalogue === null) return null;
  const copies: DemoWorkCopy[] = catalogue.movies.map((media, index) => ({
    ...readDemoWorkEvidence("radarr", value[index]),
    kind: "radarr",
    source,
    media,
  }));
  return { catalogue, copies };
}
