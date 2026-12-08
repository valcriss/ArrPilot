import { readDemoSeriesResult } from "@arrpilot/core";
import {
  createLocalArrReadFixture,
  type LocalArrOptions,
} from "./local-arr-read-fixture.js";

export function createLocalSonarrSeriesReader(options: LocalArrOptions) {
  return createLocalArrReadFixture(
    "Sonarr",
    (value) => readDemoSeriesResult({ series: value }),
    options,
  );
}
