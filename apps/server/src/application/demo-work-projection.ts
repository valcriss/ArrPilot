import {
  isDay,
  readDemoMoviesResult,
  readDemoSeriesResult,
  readDemoWorkEvidence,
  type DemoFilmReleaseEvidence,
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

// These are calendar dates. Accept an ISO day or an explicit UTC timestamp
// without converting it through the demo server's local timezone.
function readReleaseDay(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (isDay(value)) return value;
  const utc =
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,7})?(?:Z|\+00:00)$/u.exec(
      value,
    );
  const day = utc?.[1];
  return isDay(day) ? day : undefined;
}

function readRadarrReleaseEvidence(
  value: unknown,
): DemoFilmReleaseEvidence | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("minimumAvailability" in value)
  )
    return undefined;
  const minimum =
    value.minimumAvailability === "inCinemas"
      ? "theatrical"
      : value.minimumAvailability === "released"
        ? "released"
        : null;
  if (minimum === null) return undefined;
  const theatricalOn = readReleaseDay(
    "inCinemas" in value ? value.inCinemas : undefined,
  );
  const digitalOn = readReleaseDay(
    "digitalRelease" in value ? value.digitalRelease : undefined,
  );
  const physicalOn = readReleaseDay(
    "physicalRelease" in value ? value.physicalRelease : undefined,
  );
  return {
    minimum,
    ...(theatricalOn === undefined ? {} : { theatricalOn }),
    ...(digitalOn === undefined ? {} : { digitalOn }),
    ...(physicalOn === undefined ? {} : { physicalOn }),
  };
}

export function projectDemoRadarrWorks(source: string, value: unknown) {
  if (!Array.isArray(value)) return null;
  const catalogue = readDemoMoviesResult({ movies: value });
  if (catalogue === null) return null;
  const copies: DemoWorkCopy[] = catalogue.movies.map((media, index) => {
    const raw: unknown = value[index];
    const releaseEvidence = readRadarrReleaseEvidence(raw);
    return {
      ...readDemoWorkEvidence("radarr", raw),
      kind: "radarr",
      source,
      media,
      ...(releaseEvidence === undefined ? {} : { releaseEvidence }),
    };
  });
  return { catalogue, copies };
}
