export const demoReleasePagePath = "/api/v1/demo/release-page";
export const demoFilmReleaseReviewPath = "/api/v1/demo/film-release-review";
export const demoFilmPreparePath = "/api/v1/demo/film-release-prepare";
export const demoFilmConfirmPath = "/api/v1/demo/film-release-confirm";
export const demoFilmFollowupPath = "/api/v1/demo/film-release-followup";
export const demoFilmReceiptPath = "/api/v1/demo/film-release-receipt";
export const demoReleaseSessionPattern = /^[A-Za-z0-9_-]{32}$/u;
export const demoEpisodeReleasePagePath = "/api/v1/demo/episode-release-page";
export const demoEpisodeReleaseReviewPath =
  "/api/v1/demo/episode-release-review";
export const demoEpisodeReleaseSimulationPath =
  "/api/v1/demo/episode-release-simulation";
export const demoEpisodeReleaseReceiptPath =
  "/api/v1/demo/episode-release-receipt";

export const demoEpisodeReviewBlockReasons = [
  "rejected",
  "scope-broader",
  "scope-unknown",
  "decision-unverified",
  "fixture-transfer-active",
  "fixture-queue-unavailable",
  "fixture-history-requested",
  "fixture-history-imported",
  "fixture-history-unavailable",
] as const;

export const demoEpisodeReleaseFollowupPath =
  "/api/v1/demo/episode-release-followup";
export const demoEpisodeFollowupMilestones = [
  "accepted",
  "queued",
  "transferring",
  "transfer-completed",
  "imported",
  "failed",
] as const;

export const demoEpisodeReleaseBatchPath = "/api/v1/demo/episode-release-batch";
export const maxDemoEpisodeReleaseBatch = 8;
export function demoEpisodeBatchKey(choice: {
  source: string;
  seriesId: number;
  season: number;
  episode: number;
}): string {
  return JSON.stringify([
    choice.source,
    choice.seriesId,
    choice.season,
    choice.episode,
  ]);
}

export const demoEpisodeBatchPreparePath = "/api/v1/demo/episode-batch-prepare";
export const demoEpisodeBatchConfirmPath = "/api/v1/demo/episode-batch-confirm";
export const demoEpisodeBatchFollowupPath =
  "/api/v1/demo/episode-batch-followup";
export const demoEpisodeBatchReceiptPath = "/api/v1/demo/episode-batch-receipt";
