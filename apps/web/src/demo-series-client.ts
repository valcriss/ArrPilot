import { demoSeriesPath, readDemoSeriesResult } from "@arrpilot/core";

export async function fetchDemoSeries(signal: AbortSignal) {
  const response = await fetch(demoSeriesPath, {
    method: "GET",
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) throw new Error("Unable to load demo series");
  const payload: unknown = await response.json();
  const result = readDemoSeriesResult(payload);
  if (result === null) throw new Error("Invalid demo series response");
  return result.series;
}
