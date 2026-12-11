import {
  demoSeasonScopeStates,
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
});
export const demoSeriesSeasonOutput = demoSeriesSeasonsSchema.extend({
  preview: z
    .strictObject({
      state: z.enum(demoSeasonScopeStates),
      numbers: z.array(z.int().min(0).max(9999)).max(10000).nullable(),
    })
    .optional(),
});
