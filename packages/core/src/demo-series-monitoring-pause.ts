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
  "waiting-for-quality",
] as const;
type Phase = (typeof demoSeriesPausePhases)[number];

export type DemoSeriesPauseChoice = {
  startsOn: string;
  endsOn: string;
  simulatedDay: string;
  expectedMonitored: boolean;
  restoreAtProfileCutoff?: true | undefined;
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
  | {
      state: "conflict" | "unavailable" | "unknown-episode" | "unknown-quality";
    };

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

export function validDemoSeriesPauseChoice(
  choice: DemoSeriesPauseChoice,
): boolean {
  return (
    validDemoSeriesPauseDays(choice) &&
    (choice.restoreAtProfileCutoff !== true ||
      choice.restoreWhenFilesPresent !== undefined) &&
    (choice.restoreWhenFilesPresent === undefined ||
      validDemoPauseEpisodeSelection(choice.restoreWhenFilesPresent))
  );
}

function projection(
  choice: DemoSeriesPauseChoice,
  waiting?: "waiting-for-files" | "waiting-for-quality",
): Extract<DemoSeriesPauseResult, { state: "preview" }> {
  const { startsOn, endsOn, simulatedDay, expectedMonitored } = choice;
  const phase =
    simulatedDay < startsOn
      ? "before"
      : simulatedDay < endsOn
        ? "paused"
        : (waiting ?? "restored");
  return {
    state: "preview",
    phase,
    observedMonitored: expectedMonitored,
    simulatedMonitored:
      (phase === "before" || phase === "restored") && expectedMonitored,
  };
}

/** Require the exact authorized identity and consistent observation from both views. */
function observedMonitoringCopy(
  snapshot: DemoSeriesSnapshot,
  selection: DemoSeriesSelection,
) {
  const copy = exactDemoSeriesCopy(snapshot, selection);
  if (copy == null) return null;
  const source = snapshot.library.sources.find(
    ({ id }) => id === selection.source,
  );
  const exactRows =
    source?.kind === "sonarr" && source.status === "available"
      ? source.library.series.filter(
          ({ id, title, year }) =>
            id === selection.seriesId &&
            title === selection.title &&
            year === selection.year,
        )
      : [];
  const observed = exactRows[0];
  if (
    exactRows.length !== 1 ||
    typeof observed?.monitored !== "boolean" ||
    copy.media.monitored !== observed.monitored
  )
    return null;
  return copy;
}

export const demoSeriesActivationPath =
  "/api/v1/demo/library/series-activation-preview";
export const demoSeriesActivationPhases = ["before", "activated"] as const;

export type DemoSeriesActivationChoice = {
  activatesOn: string;
  simulatedDay: string;
  expectedMonitored: false;
};
export type DemoSeriesActivationRequest = DemoSeriesSelection &
  DemoSeriesActivationChoice;
export type DemoSeriesActivationResult =
  | {
      state: "preview";
      phase: (typeof demoSeriesActivationPhases)[number];
      observedMonitored: false;
      simulatedMonitored: boolean;
    }
  | { state: "conflict" | "unavailable" };

export function validDemoSeriesActivationChoice(
  choice: DemoSeriesActivationChoice,
): boolean {
  return (
    choice.expectedMonitored === false &&
    isDay(choice.activatesOn) &&
    isDay(choice.simulatedDay)
  );
}

function activationProjection(
  choice: DemoSeriesActivationChoice,
): Extract<DemoSeriesActivationResult, { state: "preview" }> {
  const simulatedMonitored = choice.simulatedDay >= choice.activatesOn;
  return {
    state: "preview",
    phase: simulatedMonitored ? "activated" : "before",
    observedMonitored: false,
    simulatedMonitored,
  };
}

/** A counterfactual for an inactive series, not a way to restore or configure it. */
export function projectDemoSeriesActivation(
  snapshot: DemoSeriesSnapshot,
  request: DemoSeriesActivationRequest,
): DemoSeriesActivationResult | null {
  if (!validDemoSeriesActivationChoice(request)) return null;
  const copy = observedMonitoringCopy(snapshot, request);
  if (copy === null) return { state: "unavailable" };
  if (copy.media.monitored) return { state: "conflict" };
  return activationProjection(request);
}

export function readDemoSeriesActivationResult(
  input: unknown,
  request: DemoSeriesActivationChoice,
): DemoSeriesActivationResult | null {
  if (
    !validDemoSeriesActivationChoice(request) ||
    typeof input !== "object" ||
    input === null ||
    !("state" in input)
  )
    return null;
  if (input.state === "conflict" || input.state === "unavailable")
    return { state: input.state };
  const expected = activationProjection(request);
  return input.state === "preview" &&
    "phase" in input &&
    input.phase === expected.phase &&
    "observedMonitored" in input &&
    input.observedMonitored === false &&
    "simulatedMonitored" in input &&
    input.simulatedMonitored === expected.simulatedMonitored
    ? expected
    : null;
}

/** A stateless counterfactual. The result cannot be applied or scheduled. */
export function projectDemoSeriesPause(
  snapshot: DemoSeriesSnapshot,
  request: DemoSeriesPauseRequest,
): DemoSeriesPauseResult | null {
  if (!validDemoSeriesPauseChoice(request)) return null;
  const copy = observedMonitoringCopy(snapshot, request);
  if (copy === null) return { state: "unavailable" };
  if (copy.media.monitored !== request.expectedMonitored)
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
  if (files.includes(false)) return projection(request, "waiting-for-files");
  if (request.restoreAtProfileCutoff !== true) return projection(request);
  const policy = copy.episodeQualityProfile;
  const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
  if (
    !policy ||
    !validId(policy.id) ||
    !policy.ranks.every(validId) ||
    new Set(policy.ranks).size !== policy.ranks.length
  )
    return { state: "unknown-quality" };
  const cutoffRank = policy.ranks.indexOf(policy.cutoff);
  if (cutoffRank < 0) return { state: "unknown-quality" };
  const filesByEpisode = new Map(
    policy.files.map((file) => [file.episodeId, file]),
  );
  if (filesByEpisode.size !== policy.files.length)
    return { state: "unknown-quality" };
  const idsByPosition = new Map(
    copy.episodeEvidence?.map((row) => [
      demoEpisodePositionKey(row),
      row.nativeId,
    ]),
  );
  const ranks = preview.positions.map((row) => {
    const id = idsByPosition.get(demoEpisodePositionKey(row));
    const file = id === undefined ? undefined : filesByEpisode.get(id);
    return file?.profileId === policy.id
      ? policy.ranks.indexOf(file.qualityId)
      : -1;
  });
  if (ranks.includes(-1)) return { state: "unknown-quality" };
  return projection(
    request,
    ranks.some((rank) => rank < cutoffRank) ? "waiting-for-quality" : undefined,
  );
}

export function readDemoSeriesPauseResult(
  input: unknown,
  request: DemoSeriesPauseChoice,
): DemoSeriesPauseResult | null {
  if (
    !validDemoSeriesPauseChoice(request) ||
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
  const checkQuality = checkFiles && request.restoreAtProfileCutoff === true;
  if (input.state === "unknown-quality")
    return checkQuality ? { state: "unknown-quality" } : null;
  const phase = "phase" in input ? input.phase : undefined;
  const waiting =
    (checkFiles && phase === "waiting-for-files") ||
    (checkQuality && phase === "waiting-for-quality")
      ? phase
      : undefined;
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
