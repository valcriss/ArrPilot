import { demoSourceIdPattern } from "@arrpilot/core";
import { z } from "zod/v4";

export const demoSeriesSelectionSchema = z.strictObject({
  source: z.string().regex(demoSourceIdPattern),
  seriesId: z.int().positive(),
  title: z.string().min(1).max(160),
  year: z.int().min(1900).max(2200),
});

export const demoSeriesSeasonsSchema = z.strictObject({
  observation: z.enum(["unavailable", "empty", "observed"]),
  seasons: z.array(z.int().min(0).max(9999)).max(10000).nullable(),
});
