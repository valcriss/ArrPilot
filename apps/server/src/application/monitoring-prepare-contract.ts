import { z } from "zod";
import { movieMonitoringTarget } from "./radarr-movie-monitoring-contract.js";
// Pure schemas shared by the production boundary and exact native execution.
export const movieMonitoringPrepareQuery = movieMonitoringTarget.extend({
  monitored: z.boolean(),
});
const source = z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  id = z.int().positive().max(2147483647);
const position = z.strictObject({
  seasonNumber: z.int().min(0).max(999),
  episodeNumber: z.int().min(0).max(999999),
});
export const episodeMonitoringInspectQuery = z.strictObject({
  source,
  seriesId: id,
  tvdbId: id,
});
export const episodeMonitoringPrepareQuery = z
  .strictObject({
    source,
    seriesId: id,
    tvdbId: id,
    operation: z.enum(["add-only", "remove-only"]),
    includeSpecials: z.boolean(),
    positions: z
      .array(position)
      .min(1)
      .max(100)
      .refine(
        (v) =>
          new Set(v.map((x) => x.seasonNumber + ":" + x.episodeNumber)).size ===
          v.length,
      ),
  })
  .refine(
    (v) => v.includeSpecials === v.positions.some((x) => x.seasonNumber === 0),
  );
