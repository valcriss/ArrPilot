import { demoSourceIdPattern } from "./demo-library.js";

export const demoMovieTagsPath = "/api/v1/demo/movie-tags";
export const maxDemoMovieTags = 8;
export type DemoMovieTag = { id: number; label: string };
export type DemoMovieTagChoice = { source: string; ids: readonly number[] };
export type DemoMovieTagCatalogue = { source: string; options: DemoMovieTag[] };

export function readDemoMovieTagCatalogue(
  value: unknown,
): DemoMovieTagCatalogue | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("source" in value) ||
    typeof value.source !== "string" ||
    !demoSourceIdPattern.test(value.source) ||
    !("options" in value) ||
    !Array.isArray(value.options) ||
    value.options.length > maxDemoMovieTags
  )
    return null;
  const options: DemoMovieTag[] = [];
  const seen = new Set<number>();
  for (const raw of value.options as unknown[]) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("id" in raw) ||
      typeof raw.id !== "number" ||
      !Number.isInteger(raw.id) ||
      raw.id < 1 ||
      raw.id > 2_147_483_647 ||
      seen.has(raw.id) ||
      !("label" in raw) ||
      typeof raw.label !== "string" ||
      raw.label.trim().length === 0 ||
      raw.label.length > 120
    )
      return null;
    seen.add(raw.id);
    options.push({ id: raw.id, label: raw.label });
  }
  return { source: value.source, options };
}

/** Only resolve labels from the selected destination; this does not build an update. */
export function previewDemoMovieTags(
  destination: string,
  raw: unknown,
  request: DemoMovieTagChoice | undefined,
) {
  const catalogue = readDemoMovieTagCatalogue(raw);
  const options = catalogue?.source === destination ? catalogue.options : null;
  const base = { options };
  if (request === undefined)
    return { ...base, state: "not-requested" } as const;
  if (request.source !== destination)
    return { ...base, state: "wrong-destination" } as const;
  if (options === null)
    return { ...base, state: "catalogue-unavailable" } as const;
  const selected = options.filter(({ id }) => request.ids.includes(id));
  if (request.ids.length < 1 || selected.length !== request.ids.length)
    return { ...base, state: "unknown-tag" } as const;
  return { ...base, state: "selected", selected } as const;
}
