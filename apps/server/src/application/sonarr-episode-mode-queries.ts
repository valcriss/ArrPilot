import { z } from "zod";
import { episodeMonitoringInspectQuery } from "./monitoring-prepare-contract.js";
import { sonarrEpisodeMode } from "./sonarr-episode-mode-plan.js";
const source = episodeMonitoringInspectQuery.shape.source;
export const episodeModeReviewQuery = episodeMonitoringInspectQuery.extend({
  strategy: z.enum(["additive", "replacement"]),
  includeSpecials: z.boolean(),
  mode: sonarrEpisodeMode,
});
export const episodeModeConfirmQuery = z.strictObject({
  source,
  reviewId: z.uuidv4(),
  planDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  confirmedByUser: z.literal(true),
});

// The production confirmations repeat the exact series/TVDB identity so that
// the OAuth mode credential can be minted before it can access the review.
const identity = {
  seriesId: episodeModeReviewQuery.shape.seriesId,
  tvdbId: episodeModeReviewQuery.shape.tvdbId,
};
export const productionEpisodeModeConfirmQuery =
  episodeModeConfirmQuery.extend(identity);
export const productionEpisodeModeCancelQuery =
  productionEpisodeModeConfirmQuery.omit({ confirmedByUser: true });
export const productionEpisodeModeReceiptQuery =
  productionEpisodeModeCancelQuery.extend({
    step: z.union([z.literal(1), z.literal(2)]),
  });
