import { readDemoSeriesResult, type DemoSeriesResult } from "@arrpilot/core";
import { demoSonarrResponse } from "./demo-sonarr-fixture.js";

export function readDemoSeries(): DemoSeriesResult {
  const snapshot = readDemoSeriesResult({ series: demoSonarrResponse });
  if (snapshot === null) throw new Error("Invalid demo series fixture");
  return snapshot;
}
