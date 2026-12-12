import {
  demoMonitoringHistoryActors,
  demoMonitoringHistoryChannels,
  demoMonitoringHistoryKinds,
  demoMonitoringHistoryIdPattern,
  demoMonitoringUndoFailures,
  demoSourceIdPattern,
  isDemoBroadcastInstant,
  maxDemoMonitoringHistory,
} from "@arrpilot/core";
import { z } from "zod/v4";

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
