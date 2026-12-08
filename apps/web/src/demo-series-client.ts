import {
  demoLibraryPath,
  demoMoviesPath,
  demoSeriesPath,
  readDemoLibraryResult,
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

export async function fetchDemoLibrary(signal: AbortSignal) {
  const result = readDemoLibraryResult(
    await readDemoCatalogue(demoLibraryPath, signal),
  );
  if (result === null) throw new Error("Invalid demo library response");
  return result.sources;
}
