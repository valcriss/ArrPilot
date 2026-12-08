import { readDemoMoviesResult } from "@arrpilot/core";
import {
  createLocalArrReadFixture,
  type LocalArrOptions,
} from "./local-arr-read-fixture.js";

export function createLocalRadarrMoviesReader(options: LocalArrOptions) {
  return createLocalArrReadFixture(
    "Radarr",
    (value) => readDemoMoviesResult({ movies: value }),
    options,
  );
}
