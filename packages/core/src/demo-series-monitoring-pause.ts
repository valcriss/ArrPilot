import {
  demoEpisodePositionKey,
  maxDemoEpisodeChoice,
  projectDemoSeriesEpisodes,
  type DemoEpisodePosition,
} from "./demo-series-episodes.js";
import { isDay } from "./demo-missing-films.js";
import {
  exactDemoSeriesCopy,
  type DemoSeriesSelection,
  type DemoSeriesSnapshot,
} from "./demo-series-seasons.js";

export const demoSeriesPausePath = "/api/v1/demo/library/series-pause-preview";
export const demoSeriesPausePhases = [
  "before",
  "paused",
  "restored",
  "waiting-for-files",
] as const;
type Phase = (typeof demoSeriesPausePhases)[number];

export type DemoSeriesPauseChoice = {
  startsOn: string;
  endsOn: string;
  simulatedDay: string;
  expectedMonitored: boolean;
  restoreWhenFilesPresent?: readonly DemoEpisodePosition[] | undefined;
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
  | { state: "conflict" | "unavailable" | "unknown-episode" };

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

export function validDemoPauseEpisodeSelection(
  positions: readonly DemoEpisodePosition[],
): boolean {
  return (
    positions.length > 0 &&
    positions.length <= maxDemoEpisodeChoice &&
    positions.every(
      ({ season, episode }) =>
        Number.isInteger(season) &&
        season >= 0 &&
        season <= 9999 &&
        Number.isInteger(episode) &&
        episode >= 1 &&
        episode <= 9999,
    ) &&
    new Set(positions.map(demoEpisodePositionKey)).size === positions.length
  );
}

function validChoice(choice: DemoSeriesPauseChoice): boolean {
  return (
    validDemoSeriesPauseDays(choice) &&
    (choice.restoreWhenFilesPresent === undefined ||
      validDemoPauseEpisodeSelection(choice.restoreWhenFilesPresent))
  );
}

function projection(
  choice: DemoSeriesPauseChoice,
  waiting = false,
): Extract<DemoSeriesPauseResult, { state: "preview" }> {
  const { startsOn, endsOn, simulatedDay, expectedMonitored } = choice;
  const phase =
    simulatedDay < startsOn
      ? "before"
      : simulatedDay < endsOn
        ? "paused"
        : waiting
          ? "waiting-for-files"
          : "restored";
  return {
    state: "preview",
    phase,
    observedMonitored: expectedMonitored,
    simulatedMonitored:
      (phase === "before" || phase === "restored") && expectedMonitored,
  };
}

/** A stateless counterfactual. The result cannot be applied or scheduled. */
export function projectDemoSeriesPause(
  snapshot: DemoSeriesSnapshot,
  request: DemoSeriesPauseRequest,
): DemoSeriesPauseResult | null {
  if (!validChoice(request)) return null;
  const copy = exactDemoSeriesCopy(snapshot, request);
  if (copy == null) return { state: "unavailable" };
  const source = snapshot.library.sources.find(
    ({ id }) => id === request.source,
  );
  const exactRows =
    source?.kind === "sonarr" && source.status === "available"
      ? source.library.series.filter(
          ({ id, title, year }) =>
            id === request.seriesId &&
            title === request.title &&
            year === request.year,
        )
      : [];
  const observed = exactRows[0];
  if (
    exactRows.length !== 1 ||
    typeof observed?.monitored !== "boolean" ||
    copy.media.monitored !== observed.monitored
  )
    return { state: "unavailable" };
  if (observed.monitored !== request.expectedMonitored)
    return { state: "conflict" };
  const positions = request.restoreWhenFilesPresent;
  if (positions === undefined || request.simulatedDay < request.endsOn)
    return projection(request);
  const episodes = projectDemoSeriesEpisodes(snapshot, request, positions);
  const preview = episodes?.preview;
  if (preview?.state === "unknown-episode") return { state: "unknown-episode" };
  if (
    preview?.state !== "resolved" ||
    !preview.positions ||
    !episodes?.observations
  )
    return { state: "unavailable" };
  const observations = new Map(
    episodes.observations.episodes.map(
      (row) => [demoEpisodePositionKey(row), row.hasFile] as const,
    ),
  );
  const files = preview.positions.map((row) =>
    observations.get(demoEpisodePositionKey(row)),
  );
  if (!files.every((hasFile) => typeof hasFile === "boolean"))
    return { state: "unavailable" };
  return projection(request, files.includes(false));
}

export function readDemoSeriesPauseResult(
  input: unknown,
  request: DemoSeriesPauseChoice,
): DemoSeriesPauseResult | null {
  if (
    !validChoice(request) ||
    typeof input !== "object" ||
    input === null ||
    !("state" in input)
  )
    return null;
  if (input.state === "conflict" || input.state === "unavailable")
    return { state: input.state };
  const checkFiles =
    request.restoreWhenFilesPresent !== undefined &&
    request.simulatedDay >= request.endsOn;
  if (input.state === "unknown-episode")
    return checkFiles ? { state: "unknown-episode" } : null;
  const waiting =
    "phase" in input && input.phase === "waiting-for-files" && checkFiles;
  const expected = projection(request, waiting);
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
