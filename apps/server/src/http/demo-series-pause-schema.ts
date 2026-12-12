import {
  demoSeriesPausePhases,
  demoMonitoringBatchVisibleStates,
  maxDemoSeriesReviewBatch,
  validDemoSeriesReviewBatch,
  validDemoMixedMonitoringBatch,
  demoSeriesActivationPhases,
  validDemoSeriesActivationChoice,
  validDemoSeriesPauseChoice,
  validDemoPauseEpisodeSelection,
  maxDemoEpisodeChoice,
} from "@arrpilot/core";
import { z } from "zod/v4";
import { demoSeriesSelectionSchema } from "./demo-series-seasons-schema.js";

export const demoSeriesPauseInput = demoSeriesSelectionSchema
  .extend({
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    simulatedDay: z.iso.date(),
    expectedMonitored: z.boolean(),
    restoreAtProfileCutoff: z.literal(true).optional(),
    restoreWhenFilesPresent: z
      .array(
        z.strictObject({
          season: z.int().min(0).max(9999),
          episode: z.int().min(1).max(9999),
        }),
      )
      .min(1)
      .max(maxDemoEpisodeChoice)
      .refine(validDemoPauseEpisodeSelection)
      .optional(),
  })
  .refine(validDemoSeriesPauseChoice);

export const demoSeriesPauseOutput = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("preview"),
    phase: z.enum(demoSeriesPausePhases),
    observedMonitored: z.boolean(),
    simulatedMonitored: z.boolean(),
  }),
  z.strictObject({ state: z.literal("conflict") }),
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({ state: z.literal("unknown-episode") }),
  z.strictObject({ state: z.literal("unknown-quality") }),
]);

export const demoSeriesActivationInput = demoSeriesSelectionSchema
  .extend({
    activatesOn: z.iso.date(),
    simulatedDay: z.iso.date(),
    expectedMonitored: z.literal(false),
  })
  .refine(validDemoSeriesActivationChoice);

export const demoSeriesActivationOutput = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("preview"),
    phase: z.enum(demoSeriesActivationPhases),
    observedMonitored: z.literal(false),
    simulatedMonitored: z.boolean(),
  }),
  z.strictObject({ state: z.literal("conflict") }),
  z.strictObject({ state: z.literal("unavailable") }),
]);

export const demoSeriesMonitoringBatchInput = z.strictObject({
  items: z
    .array(demoSeriesSelectionSchema.extend({ expectedMonitored: z.boolean() }))
    .min(1)
    .max(maxDemoSeriesReviewBatch)
    .refine(validDemoSeriesReviewBatch),
  targetMonitored: z.boolean(),
});

const unavailableMonitoringRow = z.strictObject({
  index: z.int().nonnegative(),
  state: z.literal("unavailable"),
});
const visibleMonitoringRow = z.strictObject({
  index: z.int().nonnegative(),
  state: z.enum(demoMonitoringBatchVisibleStates),
  observedMonitored: z.boolean(),
  simulatedMonitored: z.boolean().nullable(),
  episodeCounts: z
    .strictObject({
      observed: z.int().nonnegative().max(maxDemoEpisodeChoice),
      configured: z.int().nonnegative().max(maxDemoEpisodeChoice),
      effectiveBefore: z.int().nonnegative().max(maxDemoEpisodeChoice),
      effectiveAfter: z
        .int()
        .nonnegative()
        .max(maxDemoEpisodeChoice)
        .nullable(),
    })
    .nullable(),
});
export const demoSeriesMonitoringBatchOutput = z.strictObject({
  rows: z
    .array(
      z.discriminatedUnion("state", [
        unavailableMonitoringRow,
        visibleMonitoringRow,
      ]),
    )
    .min(1)
    .max(maxDemoSeriesReviewBatch),
});

export const demoMixedMonitoringBatchInput = z.strictObject({
  items: z
    .array(
      z.discriminatedUnion("kind", [
        demoSeriesSelectionSchema.extend({
          kind: z.literal("series"),
          expectedMonitored: z.boolean(),
        }),
        demoSeriesSelectionSchema.omit({ seriesId: true }).extend({
          kind: z.literal("movie"),
          movieId: z.int().positive(),
          expectedMonitored: z.boolean(),
        }),
      ]),
    )
    .min(1)
    .max(maxDemoSeriesReviewBatch)
    .refine(validDemoMixedMonitoringBatch),
  targetMonitored: z.boolean(),
});

export const demoMixedMonitoringBatchOutput = z.strictObject({
  rows: z
    .array(
      z.discriminatedUnion("state", [
        unavailableMonitoringRow,
        visibleMonitoringRow
          .extend({ filmHasFile: z.boolean().optional() })
          .refine(
            (row) =>
              row.filmHasFile === undefined || row.episodeCounts === null,
          ),
      ]),
    )
    .min(1)
    .max(maxDemoSeriesReviewBatch),
});
