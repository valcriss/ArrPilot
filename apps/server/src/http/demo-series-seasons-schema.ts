import {
  demoSeasonScopeStates,
  demoSonarrMonitorChoices,
  demoSonarrSearchChoices,
  demoSonarrIntentStates,
  demoFutureSeasonPolicies,
  demoFuturePolicyStates,
  demoEpisodePreviewStates,
  demoEpisodeMonitoringModes,
  demoEpisodeMonitoringStates,
  demoEpisodeMonitoringEffects,
  demoEpisodePositionKey,
  maxDemoEpisodeChoice,
  demoSourceIdPattern,
  demoSeriesTypes,
  demoSeriesSettingStates,
  demoSeriesReviewStates,
  demoSeriesReviewFields,
  maxDemoSeasonChoice,
  maxDemoSeriesReviewBatch,
  validDemoSeriesReviewBatch,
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
const intentInput = {
  monitor: z.enum(demoSonarrMonitorChoices).optional(),
  search: z.enum(demoSonarrSearchChoices).optional(),
};
const intentOutput = z
  .strictObject({
    monitor: z.enum(demoSonarrMonitorChoices).nullable(),
    search: z.enum(demoSonarrSearchChoices).nullable(),
    state: z.enum(demoSonarrIntentStates),
    capability: z.literal("not-verified"),
  })
  .optional();

export const demoSeriesSeasonInput = demoSeriesSelectionSchema.extend({
  ...intentInput,
  choice: demoSeasonChoiceSchema.optional(),
  future: z.enum(demoFutureSeasonPolicies).optional(),
});
export const demoSeriesSeasonOutput = demoSeriesSeasonsSchema.extend({
  intentPreview: intentOutput,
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
export const demoSeriesEpisodeInput = demoSeriesSelectionSchema
  .extend({
    ...intentInput,
    monitoringMode: z.enum(demoEpisodeMonitoringModes).optional(),
    monitoringSeasons: z
      .array(z.int().min(0).max(9999))
      .min(1)
      .max(maxDemoSeasonChoice)
      .refine((seasons) => new Set(seasons).size === seasons.length)
      .optional(),
    positions: z
      .array(demoEpisodePositionSchema)
      .min(1)
      .max(maxDemoEpisodeChoice)
      .refine((p) => new Set(p.map(demoEpisodePositionKey)).size === p.length)
      .optional(),
  })
  .refine(
    ({ monitoringMode, monitor, search }) =>
      monitoringMode === undefined ||
      (monitor === undefined && search === undefined),
  )
  .refine(
    ({ monitoringMode, monitoringSeasons, positions }) =>
      monitoringSeasons === undefined ||
      (monitoringMode !== undefined && positions === undefined),
  );
export const demoSeriesEpisodeOutput = z.strictObject({
  intentPreview: intentOutput,
  monitoringPreview: z
    .strictObject({
      mode: z.enum(demoEpisodeMonitoringModes),
      state: z.enum(demoEpisodeMonitoringStates),
      scope: z.literal("observed-only"),
      seasons: z
        .array(z.int().min(0).max(9999))
        .min(1)
        .max(maxDemoSeasonChoice)
        .optional(),
      effects: z
        .array(
          demoEpisodePositionSchema.extend({
            effect: z.enum(demoEpisodeMonitoringEffects),
          }),
        )
        .max(maxDemoEpisodeChoice)
        .nullable(),
    })
    .optional(),
  observation: z.enum(["unavailable", "empty", "observed"]),
  episodes: z
    .array(demoEpisodePositionSchema)
    .max(maxDemoEpisodeChoice)
    .nullable(),
  observations: z
    .strictObject({
      seriesMonitored: z.boolean(),
      episodes: z
        .array(
          demoEpisodePositionSchema.extend({
            monitored: z.boolean(),
            effectivelyMonitored: z.boolean(),
            fileComparisonAvailable: z.literal(true).optional(),
            hasFile: z.boolean(),
          }),
        )
        .min(1)
        .max(maxDemoEpisodeChoice),
    })
    .optional(),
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

const demoSettingId = z.int().positive().max(2_147_483_647);
const reviewSeasonNumbers = z
  .array(z.int().min(0).max(9999))
  .max(maxDemoSeasonChoice)
  .refine((seasons) => new Set(seasons).size === seasons.length);

export const demoSeriesSettingsInput = demoSeriesSelectionSchema
  .extend({
    ...intentInput,
    future: z.enum(demoFutureSeasonPolicies).optional(),
    seriesType: z.enum(demoSeriesTypes).optional(),
    profileId: demoSettingId.optional(),
    folderId: demoSettingId.optional(),
    reviewSeasons: reviewSeasonNumbers.optional(),
  })
  .refine(
    ({ reviewSeasons, future, monitor, search }) =>
      reviewSeasons !== undefined ||
      (future === undefined && monitor === undefined && search === undefined),
  );

export const demoSeriesSettingsOutput = z.strictObject({
  source: z.string().regex(demoSourceIdPattern),
  observedType: z.null(),
  requestedType: z.enum(demoSeriesTypes).nullable(),
  catalogue: z
    .strictObject({
      source: z.string().regex(demoSourceIdPattern),
      profiles: z
        .array(
          z.strictObject({
            id: demoSettingId,
            label: z.string().min(1).max(120),
          }),
        )
        .max(64),
      folders: z
        .array(
          z.strictObject({
            id: demoSettingId,
            label: z.string().min(1).max(256),
          }),
        )
        .max(64),
    })
    .nullable(),
  profile: z.enum(demoSeriesSettingStates),
  folder: z.enum(demoSeriesSettingStates),
  review: z
    .strictObject({
      observed: demoSeriesSeasonsSchema,
      seasons: z
        .array(z.int().min(0).max(9999))
        .max(maxDemoSeasonChoice)
        .nullable(),
      missing: z
        .array(z.enum(demoSeriesReviewFields))
        .max(demoSeriesReviewFields.length),
      state: z.enum(demoSeriesReviewStates),
      capability: z.literal("not-verified"),
      futurePreview: z
        .strictObject({
          intent: z.enum(demoFutureSeasonPolicies),
          state: z.enum(demoFuturePolicyStates),
        })
        .optional(),
      intentPreview: intentOutput,
    })
    .optional(),
});

export const demoSeriesBatchReviewInput = z.strictObject({
  items: z
    .array(
      demoSeriesSettingsInput.safeExtend({
        reviewSeasons: reviewSeasonNumbers,
      }),
    )
    .min(1)
    .max(maxDemoSeriesReviewBatch)
    .refine(validDemoSeriesReviewBatch),
});
const batchIndex = z
  .int()
  .min(0)
  .max(maxDemoSeriesReviewBatch - 1);
export const demoSeriesBatchReviewOutput = z.strictObject({
  capability: z.literal("not-verified"),
  rows: z
    .array(
      z.discriminatedUnion("state", [
        z.strictObject({ index: batchIndex, state: z.literal("unavailable") }),
        z.strictObject({
          index: batchIndex,
          state: z.literal("reviewed"),
          preview: demoSeriesSettingsOutput,
        }),
      ]),
    )
    .min(1)
    .max(maxDemoSeriesReviewBatch),
});
