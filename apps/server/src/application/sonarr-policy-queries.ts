import { z } from "zod";
import { sonarrSeriesMonitoringPolicyChange } from "./sonarr-series-monitoring-policy-contract.js";
import { sonarrSeasonMonitoringPolicyChange } from "./sonarr-season-monitoring-policy-contract.js";

const source = z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  id = z.int().positive().max(2147483647);
export const seriesMonitoringPolicyInspectQuery = z.strictObject({
  source,
  seriesId: id,
  tvdbId: id,
});
export const seriesMonitoringPolicyPrepareQuery =
  seriesMonitoringPolicyInspectQuery.extend({
    change: sonarrSeriesMonitoringPolicyChange,
  });
export const seriesMonitoringPolicyConfirmQuery = z.strictObject({
  source,
  proof: z.uuidv4(),
});
export const seriesMonitoringPolicyReceiptQuery = z.strictObject({
  source,
  operationId: z.uuidv4(),
});
export const seriesMonitoringPolicyHistoryQuery = z.strictObject({
  source,
  limit: z.int().min(1).max(50),
  before: z
    .strictObject({ createdAtMs: z.int().positive(), operationId: z.uuidv4() })
    .nullable(),
});
export const seriesMonitoringPolicyUndoQuery =
  seriesMonitoringPolicyReceiptQuery;

const seasonPolicyIdentity = z.strictObject({
  source,
  seriesId: id,
  tvdbId: id,
});
export const seasonMonitoringPolicyInspectQuery = seasonPolicyIdentity.extend({
  seasonNumber: z.int().min(0).max(999),
});
export const seasonMonitoringPolicyPrepareQuery = seasonPolicyIdentity.extend({
  change: sonarrSeasonMonitoringPolicyChange,
});
export const seasonMonitoringPolicyConfirmQuery = z.strictObject({
  source,
  proof: z.uuidv4(),
});
export const seasonMonitoringPolicyReceiptQuery = z.strictObject({
  source,
  operationId: z.uuidv4(),
});
export const seasonMonitoringPolicyHistoryQuery = z.strictObject({
  source,
  limit: z.int().min(1).max(50),
  before: z
    .strictObject({ createdAtMs: z.int().positive(), operationId: z.uuidv4() })
    .nullable(),
});
export const seasonMonitoringPolicyUndoQuery =
  seasonMonitoringPolicyReceiptQuery;
