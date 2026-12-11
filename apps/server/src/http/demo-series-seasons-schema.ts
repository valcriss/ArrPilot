import {
  demoSeasonScopeStates,
  demoFutureSeasonPolicies,
  demoFuturePolicyStates,
  demoEpisodePreviewStates,
  demoEpisodePositionKey,
  maxDemoEpisodeChoice,
  demoSourceIdPattern,
  maxDemoSeasonChoice,
} from "@arrpilot/core";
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

const demoSeasonChoiceSchema = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("all"),
    includeSpecials: z.boolean().optional(),
  }),
  z.strictObject({
    mode: z.literal("latest"),
    count: z.int().min(1).max(maxDemoSeasonChoice),
    includeSpecials: z.boolean().optional(),
  }),
  z.strictObject({
    mode: z.literal("exact"),
    numbers: z
      .array(z.int().min(0).max(9999))
      .min(1)
      .max(maxDemoSeasonChoice)
      .refine((numbers) => new Set(numbers).size === numbers.length),
  }),
]);
export const demoSeriesSeasonInput = demoSeriesSelectionSchema.extend({
  choice: demoSeasonChoiceSchema.optional(),
  future: z.enum(demoFutureSeasonPolicies).optional(),
});
export const demoSeriesSeasonOutput = demoSeriesSeasonsSchema.extend({
  futurePreview: z
    .strictObject({
      intent: z.enum(demoFutureSeasonPolicies),
      state: z.enum(demoFuturePolicyStates),
    })
    .optional(),
  preview: z
    .strictObject({
      state: z.enum(demoSeasonScopeStates),
      numbers: z.array(z.int().min(0).max(9999)).max(10000).nullable(),
    })
    .optional(),
});

const demoEpisodePositionSchema = z.strictObject({
  season: z.int().min(0).max(9999),
  episode: z.int().min(1).max(9999),
});
export const demoSeriesEpisodeInput = demoSeriesSelectionSchema.extend({
  positions: z
    .array(demoEpisodePositionSchema)
    .min(1)
    .max(maxDemoEpisodeChoice)
    .refine((p) => new Set(p.map(demoEpisodePositionKey)).size === p.length)
    .optional(),
});
export const demoSeriesEpisodeOutput = z.strictObject({
  observation: z.enum(["unavailable", "empty", "observed"]),
  episodes: z
    .array(demoEpisodePositionSchema)
    .max(maxDemoEpisodeChoice)
    .nullable(),
  preview: z
    .strictObject({
      state: z.enum(demoEpisodePreviewStates),
      positions: z
        .array(demoEpisodePositionSchema)
        .max(maxDemoEpisodeChoice)
        .nullable(),
    })
    .optional(),
});
