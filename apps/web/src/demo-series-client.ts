import {
  demoLibrarySearchPath,
  demoSeriesBatchReviewPath,
  readDemoSeriesBatchReview,
  validDemoSeriesReviewBatch,
  type DemoSeriesBatchItem,
  demoSeriesSeasonsPath,
  demoSeriesEpisodesPath,
  demoSeriesSettingsPath,
  readDemoSeriesSettings,
  type DemoSeriesSettingsChoice,
  readDemoSeriesEpisodes,
  type DemoEpisodePosition,
  type DemoEpisodeMonitoringMode,
  readDemoSeriesSeasons,
  readDemoSeriesScope,
  matchesDemoSonarrIntent,
  withDemoSonarrIntent,
  previewDemoSonarrIntent,
  type DemoSonarrIntentRequest,
  type DemoSeriesScopeRequest,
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
function appendIntent(
  values: URLSearchParams,
  intent?: DemoSonarrIntentRequest,
) {
  if (intent?.monitor !== undefined) values.set("monitor", intent.monitor);
  if (intent?.search !== undefined) values.set("search", intent.search);
}
function exactSeriesUrl(
  selection: DemoSeriesSelection,
  request?: DemoSeriesScopeRequest & DemoSonarrIntentRequest,
) {
  const values = seriesQuery(selection);
  if (request?.choice !== undefined)
    values.set("choice", JSON.stringify(request.choice));
  if (request?.future !== undefined) values.set("future", request.future);
  appendIntent(values, request);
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
  request: DemoSeriesScopeRequest & DemoSonarrIntentRequest,
  signal: AbortSignal,
) {
  const raw = await readDemoCatalogue(
    exactSeriesUrl(selection, request),
    signal,
  );
  const scope = readDemoSeriesScope(raw, request);
  if (scope === null) throw new Error("Invalid demo season scope response");
  const intentPreview = previewDemoSonarrIntent(
    {
      observation: scope.snapshot.observation,
      preview: scope.preview,
      futurePreview: scope.futurePreview,
    },
    request,
  );
  if (!matchesDemoSonarrIntent(raw, intentPreview))
    throw new Error("Invalid demo Sonarr intent response");
  return {
    ...scope,
    ...(intentPreview === undefined ? {} : { intentPreview }),
  };
}

export async function fetchDemoSeriesEpisodes(
  selection: DemoSeriesSelection,
  signal: AbortSignal,
  positions?: readonly DemoEpisodePosition[],
  intent: DemoSonarrIntentRequest = {},
  monitoringMode?: DemoEpisodeMonitoringMode,
  monitoringSeasons?: readonly number[],
) {
  const values = seriesQuery(selection);
  if (positions !== undefined)
    values.set("positions", JSON.stringify(positions));
  appendIntent(values, intent);
  if (monitoringMode !== undefined)
    values.set("monitoringMode", monitoringMode);
  if (monitoringSeasons !== undefined)
    values.set("monitoringSeasons", JSON.stringify(monitoringSeasons));
  const raw = await readDemoCatalogue(
    demoSeriesEpisodesPath + "?" + values.toString(),
    signal,
  );
  const scope = readDemoSeriesEpisodes(
    raw,
    positions,
    monitoringMode,
    monitoringSeasons,
  );
  if (scope === null) throw new Error("Invalid demo series episode response");
  const response = withDemoSonarrIntent(scope, intent);
  if (!matchesDemoSonarrIntent(raw, response.intentPreview))
    throw new Error("Invalid demo Sonarr intent response");
  return response;
}

export async function fetchDemoSeriesSettings(
  selection: DemoSeriesSelection,
  signal: AbortSignal,
  choice: DemoSeriesSettingsChoice = {},
) {
  const values = seriesQuery(selection);
  if (choice.seriesType !== undefined)
    values.set("seriesType", choice.seriesType);
  if (choice.profileId !== undefined)
    values.set("profileId", String(choice.profileId));
  if (choice.folderId !== undefined)
    values.set("folderId", String(choice.folderId));
  if (choice.reviewSeasons !== undefined)
    values.set("reviewSeasons", JSON.stringify(choice.reviewSeasons));
  if (choice.future !== undefined) values.set("future", choice.future);
  appendIntent(values, choice);
  const result = readDemoSeriesSettings(
    await readDemoCatalogue(
      demoSeriesSettingsPath + "?" + values.toString(),
      signal,
    ),
    selection.source,
    choice,
  );
  if (result === null) throw new Error("Invalid demo series settings response");
  return result;
}

export async function fetchDemoSeriesBatchReview(
  items: readonly DemoSeriesBatchItem[],
  signal: AbortSignal,
) {
  if (!validDemoSeriesReviewBatch(items))
    throw new Error("Invalid demo series batch");
  const response = await fetch(demoSeriesBatchReviewPath, {
    method: "POST",
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
    signal,
  });
  if (!response.ok) throw new Error("Unable to load demo series batch");
  const result = readDemoSeriesBatchReview(await response.json(), items);
  if (result === null) throw new Error("Invalid demo series batch response");
  return result;
}
