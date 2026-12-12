import {
  demoSeriesPausePhases,
  validDemoSeriesPauseDays,
} from "@arrpilot/core";
import { z } from "zod/v4";
import { demoSeriesSelectionSchema } from "./demo-series-seasons-schema.js";

export const demoSeriesPauseInput = demoSeriesSelectionSchema
  .extend({
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    simulatedDay: z.iso.date(),
    expectedMonitored: z.boolean(),
  })
  .refine(validDemoSeriesPauseDays);

export const demoSeriesPauseOutput = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("preview"),
    phase: z.enum(demoSeriesPausePhases),
    observedMonitored: z.boolean(),
    simulatedMonitored: z.boolean(),
  }),
  z.strictObject({ state: z.literal("conflict") }),
  z.strictObject({ state: z.literal("unavailable") }),
]);
