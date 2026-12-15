import {
  demoMonitoringHistoryActors,
  demoMonitoringHistoryChannels,
  demoMonitoringHistoryKinds,
  demoMonitoringHistoryIdPattern,
  demoMonitoringUndoFailures,
  demoMonitoringUndoBatchBlockers,
  maxDemoMonitoringUndoBatch,
  demoSourceIdPattern,
  isDemoBroadcastInstant,
  maxDemoMonitoringHistory,
} from "@arrpilot/core";
import { z } from "zod/v4";
import { demoSimulationRetryId } from "../application/demo-monitoring-simulation-journal.js";
import { demoMixedMonitoringBatchInput } from "./demo-series-pause-schema.js";

const eventId = z.string().regex(demoMonitoringHistoryIdPattern);
const moment = z.string().refine(isDemoBroadcastInstant);
const event = z
  .strictObject({
    id: eventId,
    kind: z.enum(demoMonitoringHistoryKinds),
    source: z.string().regex(demoSourceIdPattern),
    nativeId: z.int().positive(),
    title: z.string().min(1).max(160),
    year: z.int().min(1900).max(2200),
    actor: z.enum(demoMonitoringHistoryActors),
    channel: z.enum(demoMonitoringHistoryChannels),
    changedAt: moment,
    before: z.boolean(),
    after: z.boolean(),
  })
  .refine(({ before, after }) => before !== after);

export const demoMonitoringHistoryOutput = z.strictObject({
  asOf: moment,
  events: z.array(event).max(maxDemoMonitoringHistory),
});

export const demoMonitoringUndoInput = z.strictObject({ eventId });
export const demoMonitoringUndoOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.enum(demoMonitoringUndoFailures) }),
  z
    .strictObject({
      state: z.literal("preview"),
      eventId,
      observedMonitored: z.boolean(),
      simulatedMonitored: z.boolean(),
    })
    .refine(
      ({ observedMonitored, simulatedMonitored }) =>
        observedMonitored !== simulatedMonitored,
    ),
]);

export const demoMonitoringSimulationInput =
  demoMixedMonitoringBatchInput.safeExtend({
    confirmed: z.literal(true),
    retry: z
      .strictObject({
        nonce: z.string().length(32).regex(demoSimulationRetryId),
        issuedAt: moment,
      })
      .optional(),
  });
export const demoMonitoringSimulationReceipt = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("recorded"),
    eventIds: z.array(eventId).min(1).max(maxDemoMonitoringHistory),
  }),
  z.strictObject({ state: z.enum(["stale", "no-changes"]) }),
]);
export const demoMonitoringSimulationUndoOutput = z.discriminatedUnion(
  "state",
  [
    z.strictObject({ state: z.enum(["unavailable", "expired", "conflict"]) }),
    z.strictObject({
      state: z.literal("preview"),
      simulatedFrom: z.boolean(),
      simulatedTo: z.boolean(),
      observedMonitored: z.boolean(),
    }),
  ],
);

export const demoMonitoringSimulationUndoBatchInput = z.strictObject({
  eventIds: z
    .array(eventId.refine((value) => !/\s/u.test(value)))
    .min(1)
    .max(maxDemoMonitoringUndoBatch)
    .refine((value) => new Set(value).size === value.length),
});
const undoBatchRow = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.enum(demoMonitoringUndoBatchBlockers) }),
    z.strictObject({
      state: z.literal("preview"),
      simulatedFrom: z.boolean(),
      simulatedTo: z.boolean(),
      observedMonitored: z.boolean(),
    }),
  ])
  .refine(
    (row) =>
      row.state !== "preview" ||
      (row.simulatedFrom !== row.simulatedTo &&
        row.observedMonitored === row.simulatedTo),
  );
export const demoMonitoringSimulationUndoBatchOutput = z.strictObject({
  rows: z.array(undoBatchRow).min(1).max(maxDemoMonitoringUndoBatch),
});
