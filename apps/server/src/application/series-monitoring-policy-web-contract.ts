import { z } from "zod";
import { sonarrSeriesMonitoringPolicyChange } from "./sonarr-series-monitoring-policy-contract.js";
import {
  seriesMonitoringPolicyInspectQuery,
  seriesMonitoringPolicyPrepareQuery,
  seriesMonitoringPolicyConfirmQuery,
  seriesMonitoringPolicyReceiptQuery,
  seriesMonitoringPolicyUndoQuery,
  seriesMonitoringPolicyHistoryQuery,
} from "./active-series-monitoring-policy-execution.js";
const source = seriesMonitoringPolicyInspectQuery.shape.source,
  id = z.int().positive().max(2147483647);
const identity = { source, seriesId: id, tvdbId: id };
const denied = z.strictObject({ state: z.literal("not-submitted") });
const noEffect = {
  searchRequested: z.literal(false),
  fileMoveRequested: z.literal(false),
  episodeFlagsChanged: z.literal(false),
  seasonFlagsChanged: z.literal(false),
};
const flags = z
  .strictObject({
    seriesMonitored: z.boolean(),
    monitorNewItems: z.enum(["all", "none"]),
    configuredEpisodes: z.int().min(0).max(10000),
    effectiveEpisodes: z.int().min(0).max(10000),
    configuredSeasons: z.int().min(0).max(1000),
    totalEpisodes: z.int().min(0).max(10000),
  })
  .refine(
    (f) =>
      f.configuredEpisodes <= f.totalEpisodes &&
      f.effectiveEpisodes === (f.seriesMonitored ? f.configuredEpisodes : 0),
  );
const change = sonarrSeriesMonitoringPolicyChange;
export const seriesMonitoringPolicyInspectionOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z.strictObject({
      state: z.literal("series-policy-inspection"),
      ...identity,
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
    b.configuredEpisodes === a.configuredEpisodes &&
    b.configuredSeasons === a.configuredSeasons &&
    b.totalEpisodes === a.totalEpisodes &&
    (c.kind === "series"
      ? b.seriesMonitored !== a.seriesMonitored &&
        a.seriesMonitored === c.monitored &&
        a.monitorNewItems === b.monitorNewItems
      : b.monitorNewItems !== a.monitorNewItems &&
        a.monitorNewItems === c.monitorNewItems &&
        a.seriesMonitored === b.seriesMonitored)
  );
}
export const seriesMonitoringPolicyReviewOutput = z.discriminatedUnion(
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
      .refine((r) =>
        r.change.kind === "series"
          ? r.flags.seriesMonitored === r.change.monitored
          : r.flags.monitorNewItems === r.change.monitorNewItems,
      ),
    z
      .strictObject({
        state: z.literal("series-policy-review"),
        ...readyFields,
      })
      .refine(matchesFlags),
  ],
);
export const seriesMonitoringPolicyUndoReviewOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z
      .strictObject({
        state: z.literal("series-policy-undo-review"),
        ...readyFields,
        undoOf: z.uuidv4(),
        downloadCancellation: z.literal(false),
      })
      .refine(matchesFlags),
  ],
);
export const seriesMonitoringPolicyReceipt = z
  .strictObject({
    operationId: z.uuidv4(),
    source: source.nullable(),
    seriesId: id,
    tvdbId: id,
    channel: z.enum(["web", "mcp"]),
    policyKind: z.enum(["series", "future-seasons"]),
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
export const seriesMonitoringPolicyExecutionOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z.strictObject({ state: z.literal("needs-reconciliation") }),
    z.strictObject({
      state: z.literal("journal-result"),
      result: z.union([
        z.strictObject({
          state: z.enum(["recorded", "replayed"]),
          receipt: seriesMonitoringPolicyReceipt,
        }),
        z.strictObject({
          state: z.enum(["conflict", "denied", "invalid", "unavailable"]),
        }),
      ]),
    }),
  ],
);
export const seriesMonitoringPolicyReceiptOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z.strictObject({
      state: z.literal("series-policy-receipt"),
      receipt: seriesMonitoringPolicyReceipt,
    }),
  ],
);
export const seriesMonitoringPolicyHistoryOutput = z.discriminatedUnion(
  "state",
  [
    denied,
    z.strictObject({
      state: z.literal("series-policy-history"),
      source,
      entries: z
        .array(
          z.strictObject({
            actor: z.string().min(1).max(128),
            receipt: seriesMonitoringPolicyReceipt,
            undoOf: z.uuidv4().nullable(),
            events: z
              .array(
                z.strictObject({
                  observedAtMs: z.int().positive(),
                  state: seriesMonitoringPolicyReceipt.shape.state,
                  reason: seriesMonitoringPolicyReceipt.shape.reason,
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
export const inspectSeriesMonitoringPolicyWebInput = z
  .strictObject({
    action: z.literal("series-policy-inspect"),
    draftId: source,
    query: seriesMonitoringPolicyInspectQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const prepareSeriesMonitoringPolicyWebInput = z
  .strictObject({
    action: z.literal("series-policy-prepare"),
    draftId: source,
    query: seriesMonitoringPolicyPrepareQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const executeSeriesMonitoringPolicyWebInput = z
  .strictObject({
    action: z.literal("series-policy-confirm"),
    draftId: source,
    query: seriesMonitoringPolicyConfirmQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const readSeriesMonitoringPolicyReceiptWebInput = z
  .strictObject({
    action: z.literal("series-policy-receipt"),
    draftId: source,
    query: seriesMonitoringPolicyReceiptQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const reconcileSeriesMonitoringPolicyReceiptWebInput = z
  .strictObject({
    action: z.literal("series-policy-reconcile"),
    draftId: source,
    query: seriesMonitoringPolicyReceiptQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const seriesMonitoringPolicyHistoryWebInput = z
  .strictObject({
    action: z.literal("series-policy-history"),
    draftId: source,
    query: seriesMonitoringPolicyHistoryQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const prepareSeriesMonitoringPolicyUndoWebInput = z
  .strictObject({
    action: z.literal("series-policy-undo-prepare"),
    draftId: source,
    query: seriesMonitoringPolicyUndoQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export const executeSeriesMonitoringPolicyUndoWebInput = z
  .strictObject({
    action: z.literal("series-policy-undo-confirm"),
    draftId: source,
    query: seriesMonitoringPolicyConfirmQuery,
  })
  .refine((r) => r.query.source === r.draftId);
export function matchesSeriesMonitoringPolicyReview(
  r: z.infer<typeof seriesMonitoringPolicyReviewOutput>,
  q: z.infer<typeof seriesMonitoringPolicyPrepareQuery>,
) {
  return (
    r.state !== "not-submitted" &&
    r.source === q.source &&
    r.seriesId === q.seriesId &&
    r.tvdbId === q.tvdbId &&
    JSON.stringify(r.change) === JSON.stringify(q.change)
  );
}
