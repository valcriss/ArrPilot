import { isDay } from "./demo-missing-films.js";
import {
  exactDemoSeriesCopy,
  type DemoSeriesSelection,
  type DemoSeriesSnapshot,
} from "./demo-series-seasons.js";

export const demoSeriesPausePath = "/api/v1/demo/library/series-pause-preview";
export const demoSeriesPausePhases = ["before", "paused", "restored"] as const;
type Phase = (typeof demoSeriesPausePhases)[number];

export type DemoSeriesPauseChoice = {
  startsOn: string;
  endsOn: string;
  simulatedDay: string;
  expectedMonitored: boolean;
};
export type DemoSeriesPauseRequest = DemoSeriesSelection &
  DemoSeriesPauseChoice;
export type DemoSeriesPauseResult =
  | {
      state: "preview";
      phase: Phase;
      observedMonitored: boolean;
      simulatedMonitored: boolean;
    }
  | { state: "conflict" | "unavailable" };

export function validDemoSeriesPauseDays(
  choice: DemoSeriesPauseChoice,
): boolean {
  const { startsOn, endsOn, simulatedDay } = choice;
  return (
    isDay(startsOn) &&
    isDay(endsOn) &&
    isDay(simulatedDay) &&
    startsOn < endsOn &&
    Date.parse(endsOn) - Date.parse(startsOn) <= 366 * 86_400_000
  );
}

function projection(
  choice: DemoSeriesPauseChoice,
): Extract<DemoSeriesPauseResult, { state: "preview" }> {
  const { startsOn, endsOn, simulatedDay, expectedMonitored } = choice;
  const phase =
    simulatedDay < startsOn
      ? "before"
      : simulatedDay < endsOn
        ? "paused"
        : "restored";
  return {
    state: "preview",
    phase,
    observedMonitored: expectedMonitored,
    simulatedMonitored: phase !== "paused" && expectedMonitored,
  };
}

/** A stateless counterfactual. The result cannot be applied or scheduled. */
export function projectDemoSeriesPause(
  snapshot: DemoSeriesSnapshot,
  request: DemoSeriesPauseRequest,
): DemoSeriesPauseResult | null {
  if (!validDemoSeriesPauseDays(request)) return null;
  const copy = exactDemoSeriesCopy(snapshot, request);
  if (copy == null) return { state: "unavailable" };
  const source = snapshot.library.sources.find(
    ({ id }) => id === request.source,
  );
  const observed =
    source?.kind === "sonarr" && source.status === "available"
      ? source.library.series.find(({ id }) => id === request.seriesId)
      : undefined;
  if (observed === undefined || copy.media.monitored !== observed.monitored)
    return { state: "unavailable" };
  if (observed.monitored !== request.expectedMonitored)
    return { state: "conflict" };
  return projection(request);
}

export function readDemoSeriesPauseResult(
  input: unknown,
  request: DemoSeriesPauseChoice,
): DemoSeriesPauseResult | null {
  if (
    !validDemoSeriesPauseDays(request) ||
    typeof input !== "object" ||
    input === null ||
    !("state" in input)
  )
    return null;
  if (input.state === "conflict" || input.state === "unavailable")
    return { state: input.state };
  const expected = projection(request);
  return input.state === "preview" &&
    "phase" in input &&
    input.phase === expected.phase &&
    "observedMonitored" in input &&
    input.observedMonitored === expected.observedMonitored &&
    "simulatedMonitored" in input &&
    input.simulatedMonitored === expected.simulatedMonitored
    ? expected
    : null;
}
