import {
  demoLibrarySearchPath,
  demoSeriesSeasonsPath,
  demoSeriesEpisodesPath,
  readDemoSeriesEpisodes,
  type DemoEpisodePosition,
  readDemoSeriesSeasons,
  readDemoSeasonScope,
  type DemoSeasonChoice,
  type DemoSeriesSelection,
  demoLibraryWorksPath,
  readDemoWorksResult,
  demoMoviesPath,
  demoSeriesPath,
  readDemoLibraryPage,
  type DemoLibraryQuery,
  readDemoMoviesResult,
  readDemoSeriesResult,
} from "@arrpilot/core";

async function readDemoCatalogue(
  path: string,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetch(path, {
    method: "GET",
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) throw new Error("Unable to load demo catalogue");
  return response.json();
}

export async function fetchDemoSeries(signal: AbortSignal) {
  const result = readDemoSeriesResult(
    await readDemoCatalogue(demoSeriesPath, signal),
  );
  if (result === null) throw new Error("Invalid demo series response");
  return result.series;
}

export async function fetchDemoMovies(signal: AbortSignal) {
  const result = readDemoMoviesResult(
    await readDemoCatalogue(demoMoviesPath, signal),
  );
  if (result === null) throw new Error("Invalid demo movies response");
  return result.movies;
}

export async function searchDemoLibrary(
  input: DemoLibraryQuery,
  signal: AbortSignal,
) {
  const values = new URLSearchParams({ kind: input.kind });
  if (input.source !== undefined) values.set("source", input.source);
  if (input.title !== undefined) values.set("title", input.title);
  if (input.year !== undefined) values.set("year", String(input.year));
  if (input.after !== undefined) values.set("after", input.after);
  if (input.limit !== undefined) values.set("limit", String(input.limit));
  const result = readDemoLibraryPage(
    await readDemoCatalogue(
      demoLibrarySearchPath + "?" + values.toString(),
      signal,
    ),
  );
  if (
    result === null ||
    result.rows.some(
      (row) =>
        row.kind !== input.kind ||
        (input.year !== undefined && row.media.year !== input.year) ||
        (input.source !== undefined && row.source !== input.source),
    )
  )
    throw new Error("Invalid demo library response");
  return result;
}

export async function fetchDemoWorks(signal: AbortSignal) {
  const result = readDemoWorksResult(
    await readDemoCatalogue(demoLibraryWorksPath, signal),
  );
  if (result === null) throw new Error("Invalid demo works response");
  return result;
}

function seriesQuery(selection: DemoSeriesSelection) {
  const values = new URLSearchParams({
    ...selection,
    seriesId: String(selection.seriesId),
    year: String(selection.year),
  });
  return values;
}
function exactSeriesUrl(
  selection: DemoSeriesSelection,
  choice?: DemoSeasonChoice,
) {
  const values = seriesQuery(selection);
  if (choice !== undefined) values.set("choice", JSON.stringify(choice));
  return demoSeriesSeasonsPath + "?" + values.toString();
}
export async function fetchDemoSeriesSeasons(
  selection: DemoSeriesSelection,
  signal: AbortSignal,
) {
  const result = readDemoSeriesSeasons(
    await readDemoCatalogue(exactSeriesUrl(selection), signal),
  );
  if (result === null) throw new Error("Invalid demo series seasons response");
  return result;
}

export async function fetchDemoSeasonScope(
  selection: DemoSeriesSelection,
  choice: DemoSeasonChoice,
  signal: AbortSignal,
) {
  const result = readDemoSeasonScope(
    await readDemoCatalogue(exactSeriesUrl(selection, choice), signal),
    choice,
  );
  if (result === null) throw new Error("Invalid demo season scope response");
  return result;
}

export async function fetchDemoSeriesEpisodes(
  selection: DemoSeriesSelection,
  signal: AbortSignal,
  positions?: readonly DemoEpisodePosition[],
) {
  const values = seriesQuery(selection);
  if (positions !== undefined)
    values.set("positions", JSON.stringify(positions));
  const result = readDemoSeriesEpisodes(
    await readDemoCatalogue(
      demoSeriesEpisodesPath + "?" + values.toString(),
      signal,
    ),
    positions,
  );
  if (result === null) throw new Error("Invalid demo series episode response");
  return result;
}
