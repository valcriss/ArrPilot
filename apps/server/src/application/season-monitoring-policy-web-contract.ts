import { z } from "zod";
import { sonarrSeasonMonitoringPolicyChange } from "./sonarr-season-monitoring-policy-contract.js";
import {
  seasonMonitoringPolicyInspectQuery,
  seasonMonitoringPolicyPrepareQuery,
  seasonMonitoringPolicyConfirmQuery,
  seasonMonitoringPolicyReceiptQuery,
  seasonMonitoringPolicyUndoQuery,
  seasonMonitoringPolicyHistoryQuery,
} from "./active-season-monitoring-policy-execution.js";
const source = seasonMonitoringPolicyInspectQuery.shape.source,
  id = z.int().positive().max(2147483647);
const identity = { source, seriesId: id, tvdbId: id };
const denied = z.strictObject({ state: z.literal("not-submitted") });
const noEffect = {
  searchRequested: z.literal(false),
  fileMoveRequested: z.literal(false),
  episodeFlagsChanged: z.literal(false),
  seriesFlagChanged: z.literal(false),
  futureSeasonPolicyChanged: z.literal(false),
};
const season = z.int().min(0).max(999);
const flags = z
  .strictObject({
    seasonNumber: season,
    seriesMonitored: z.boolean(),
    seasonConfigured: z.boolean(),
    seasonEffective: z.boolean(),
    monitorNewItems: z.enum(["all", "none"]),
    configuredEpisodes: z.int().min(0).max(1500),
    effectiveEpisodes: z.int().min(0).max(1500),
    totalEpisodes: z.int().min(0).max(1500),
  })
  .refine(
    (f) =>
      f.seasonEffective === (f.seriesMonitored && f.seasonConfigured) &&
      f.configuredEpisodes <= f.totalEpisodes &&
      f.effectiveEpisodes === (f.seriesMonitored ? f.configuredEpisodes : 0),
  );
const change = sonarrSeasonMonitoringPolicyChange;
export const seasonMonitoringPolicyInspectionOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z.strictObject({
      state: z.literal("season-policy-inspection"),
      ...identity,
      seasonNumber: season,
      flags,
      searchRequested: z.literal(false),
    }),
  ],
);
const readyFields = {
  ...identity,
  change,
  proof: z.uuidv4(),
  expiresInMs: z.literal(120000),
  before: flags,
  after: flags,
  ...noEffect,
  authorization: z.literal("confirmation-required"),
};
function matchesFlags(r: {
  change: z.infer<typeof change>;
  before: z.infer<typeof flags>;
  after: z.infer<typeof flags>;
}) {
  const { change: c, before: b, after: a } = r;
  return (
    b.seasonNumber === c.seasonNumber &&
    a.seasonNumber === c.seasonNumber &&
    b.configuredEpisodes === a.configuredEpisodes &&
    b.effectiveEpisodes === a.effectiveEpisodes &&
    b.totalEpisodes === a.totalEpisodes &&
    b.seriesMonitored === a.seriesMonitored &&
    b.monitorNewItems === a.monitorNewItems &&
    b.seasonConfigured !== a.seasonConfigured &&
    a.seasonConfigured === c.monitored
  );
}
export const seasonMonitoringPolicyReviewOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z
      .strictObject({
        state: z.literal("already-configured"),
        ...identity,
        change,
        flags,
      })
      .refine(
        (r) =>
          r.flags.seasonNumber === r.change.seasonNumber &&
          r.flags.seasonConfigured === r.change.monitored,
      ),
    z
      .strictObject({
        state: z.literal("season-policy-review"),
        ...readyFields,
      })
      .refine(matchesFlags),
  ],
);
export const seasonMonitoringPolicyUndoReviewOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z
      .strictObject({
        state: z.literal("season-policy-undo-review"),
        ...readyFields,
        undoOf: z.uuidv4(),
        downloadCancellation: z.literal(false),
      })
      .refine(matchesFlags),
  ],
);
export const seasonMonitoringPolicyReceipt = z
  .strictObject({
    operationId: z.uuidv4(),
    source: source.nullable(),
    seriesId: id,
    tvdbId: id,
    channel: z.enum(["web", "mcp"]),
    seasonNumber: season,
    beforeEnabled: z.boolean(),
    enabled: z.boolean(),
    state: z.enum([
      "reserved",
      "dispatching",
      "reported",
      "outcome-unknown",
      "change-observed",
      "refused",
    ]),
    reason: z.enum([
      "confirmed",
      "claimed",
      "dispatch-admitted",
      "native-reported",
      "transport-unknown",
      "restored-uncertain",
      "restart-uncertain",
      "authorization-changed",
      "change-observed",
      "revoked-before-dispatch",
      "preflight-refused",
      "interrupted-before-dispatch",
    ]),
    createdAtMs: z.int().positive(),
    updatedAtMs: z.int().positive(),
    searchRequested: z.literal(false),
    download: z.literal("not-verified"),
  })
  .refine(
    (r) => r.beforeEnabled !== r.enabled && r.updatedAtMs >= r.createdAtMs,
  );
export const seasonMonitoringPolicyExecutionOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z.strictObject({ state: z.literal("needs-reconciliation") }),
    z.strictObject({
      state: z.literal("journal-result"),
      result: z.union([
        z.strictObject({
          state: z.enum(["recorded", "replayed"]),
          receipt: seasonMonitoringPolicyReceipt,
        }),
        z.strictObject({
          state: z.enum(["conflict", "denied", "invalid", "unavailable"]),
        }),
      ]),
    }),
  ],
);
export const seasonMonitoringPolicyReceiptOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z.strictObject({
      state: z.literal("season-policy-receipt"),
      receipt: seasonMonitoringPolicyReceipt,
    }),
  ],
);
export const seasonMonitoringPolicyHistoryOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z.strictObject({
      state: z.literal("season-policy-history"),
      source,
      entries: z
        .array(
          z.strictObject({
            actor: z.string().min(1).max(128),
            receipt: seasonMonitoringPolicyReceipt,
            undoOf: z.uuidv4().nullable(),
            events: z
              .array(
                z.strictObject({
                  observedAtMs: z.int().positive(),
                  state: seasonMonitoringPolicyReceipt.shape.state,
                  reason: seasonMonitoringPolicyReceipt.shape.reason,
                }),
              )
              .min(1)
              .max(8),
          }),
        )
        .max(50),
      next: z
        .strictObject({
          createdAtMs: z.int().positive(),
          operationId: z.uuidv4(),
        })
        .nullable(),
    }),
  ],
);
export const inspectSeasonMonitoringPolicyWebInput = z
  .strictObject({
    action: z.literal("season-policy-inspect"),
    draftId: source,
    query: seasonMonitoringPolicyInspectQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const prepareSeasonMonitoringPolicyWebInput = z
  .strictObject({
    action: z.literal("season-policy-prepare"),
    draftId: source,
    query: seasonMonitoringPolicyPrepareQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const executeSeasonMonitoringPolicyWebInput = z
  .strictObject({
    action: z.literal("season-policy-confirm"),
    draftId: source,
    query: seasonMonitoringPolicyConfirmQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const readSeasonMonitoringPolicyReceiptWebInput = z
  .strictObject({
    action: z.literal("season-policy-receipt"),
    draftId: source,
    query: seasonMonitoringPolicyReceiptQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const reconcileSeasonMonitoringPolicyReceiptWebInput = z
  .strictObject({
    action: z.literal("season-policy-reconcile"),
    draftId: source,
    query: seasonMonitoringPolicyReceiptQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const seasonMonitoringPolicyHistoryWebInput = z
  .strictObject({
    action: z.literal("season-policy-history"),
    draftId: source,
    query: seasonMonitoringPolicyHistoryQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const prepareSeasonMonitoringPolicyUndoWebInput = z
  .strictObject({
    action: z.literal("season-policy-undo-prepare"),
    draftId: source,
    query: seasonMonitoringPolicyUndoQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const executeSeasonMonitoringPolicyUndoWebInput = z
  .strictObject({
    action: z.literal("season-policy-undo-confirm"),
    draftId: source,
    query: seasonMonitoringPolicyConfirmQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export function matchesSeasonMonitoringPolicyReview(
  r: z.infer<typeof seasonMonitoringPolicyReviewOutput>,
  q: z.infer<typeof seasonMonitoringPolicyPrepareQuery>,
) {
  return (
    r.state !== "not-submitted" &&
    r.source === q.source &&
    r.seriesId === q.seriesId &&
    r.tvdbId === q.tvdbId &&
    JSON.stringify(r.change) === JSON.stringify(q.change)
  );
}
