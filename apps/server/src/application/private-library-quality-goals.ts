import { customPreferenceReadArgs } from "./custom-web-action-policy.js";
import {
  qualityGoalGroupReference,
  qualityGoalGroupPreviewOutput,
  observeQualityGoalGroup,
  sameQualityGoalGroupTargets,
  readOwnedGoalList,
  readOwnedQualityGoalMembership,
  groupTargetsMatch,
  confirmedQualityGoalGroupReference,
  matchesQualityGoalGroupReference,
  isProductionSonarrSeriesSelection,
  isProductionSonarrAggregateReference,
  isProductionSonarrAggregateSelection,
  isProductionRadarrNamedReference,
  isProductionRadarrNamedSelection,
} from "./private-quality-goal-group.js";
import { observeMixedQualityGoalList } from "./private-quality-goal-mixed-list.js";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { createPrivateRead } from "./private-arr-draft-inspection.js";
import {
  createVerifiedArrStatus,
  createVerifiedPrivateQualityAssessmentReader,
} from "./verified-arr-status.js";
import { privateQualityProfileInput } from "./private-arr-quality-profile.js";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import {
  privateQualityGoalSelection,
  preparePrivateQualityGoal,
  projectPrivateQualityGoalProgress,
} from "./private-quality-goal-projection.js";
type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Store = Pick<
  Lease,
  | "runLibraryPersonalList"
  | "createLibraryQualityGoal"
  | "loadLibraryQualityGoal"
  | "listLibraryQualityGoals"
  | "listOwnedLibraryQualityGoalHeaders"
  | "recordLibraryQualityGoalProgress"
  | "manageLibraryQualityGoal"
  | "configureLibraryQualityGoalSchedule"
  | "readLibraryQualityGoalSchedule"
  | "setLibraryQualityGoalNoticePreference"
  | "readLibraryQualityGoalNoticePreference"
  | "readNotificationOverview"
  | "listLibraryQualityGoalNotices"
  | "markLibraryQualityGoalNotice"
>;
type ReadOptions = Parameters<typeof createPrivateRead>[0];
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];
type ReadAuth = Parameters<Store["listLibraryQualityGoals"]>[2];
type WriteAuth = Parameters<Store["configureLibraryQualityGoalSchedule"]>[2];
type MutationAuth = Parameters<Store["createLibraryQualityGoal"]>[2];
type Definition = Extract<
  Awaited<ReturnType<Store["loadLibraryQualityGoal"]>>,
  { state: "loaded" }
>["definition"];
const source = privateQualityProfileInput.shape.source;
const sources = z
  .array(source)
  .min(1)
  .max(25)
  .refine((v) => new Set(v).size === v.length);
const goalId = z.uuid();
const version = z.int().min(1).max(2_147_483_646);
export const qualityGoalCreateInput = privateQualityGoalSelection
  .extend({
    confirmedByUser: z.literal(true),
    group: qualityGoalGroupReference.optional(),
  })
  .refine(
    (v) =>
      !v.group ||
      (confirmedQualityGoalGroupReference(v.group) &&
        groupTargetsMatch(v.group, v.targets)),
  );
export const qualityGoalReadInput = z.strictObject({ goalId, sources });
export const qualityGoalHeadersInput = z.strictObject({
  page: z.int().min(1).max(100),
});
export const qualityGoalHeadersOutput = z
  .strictObject({
    state: z.literal("headers"),
    page: z.int().min(1).max(100),
    total: z.int().min(0).max(100),
    canEdit: z.boolean(),
    headers: z
      .array(
        z.strictObject({
          id: goalId,
          criterion: privateQualityGoalSelection.shape.criterion,
          dueOn: privateQualityGoalSelection.shape.dueOn,
          status: z.enum(["active", "paused"]),
          version: z.int().min(1).max(2147483647),
        }),
      )
      .max(20),
  })
  .refine(
    (v) =>
      v.headers.length ===
        Math.min(20, Math.max(0, v.total - (v.page - 1) * 20)) &&
      new Set(v.headers.map((h) => h.id)).size === v.headers.length,
  );
export const qualityGoalListInput = z.strictObject({
  sources,
  page: z.int().min(1).max(100),
});
export const qualityGoalRefreshInput = qualityGoalReadInput.extend({
  expectedVersion: version,
  confirmedByUser: z.literal(true),
});
export const qualityGoalManageInput = qualityGoalReadInput.extend({
  action: z.enum(["pause", "resume", "delete"]),
  expectedVersion: version,
  confirmedByUser: z.literal(true),
});
/** Dedicated production MCP input vocabulary: only one exact film, one
 * source, and independent explicit confirmation on each local mutation. */
export const productionQualityGoalCreateInput = z.strictObject({
  criterion: privateQualityGoalSelection.shape.criterion,
  dueOn: privateQualityGoalSelection.shape.dueOn,
  targets: z
    .array(z.strictObject({ source, target: isolatedReleaseTarget.options[1] }))
    .length(1),
  confirmedByUser: z.literal(true),
});
export const productionQualityGoalRefreshInput = qualityGoalRefreshInput.extend(
  { sources: z.array(source).length(1) },
);
export const productionQualityGoalManageInput = qualityGoalManageInput.extend({
  sources: z.array(source).length(1),
});
export const qualityGoalScheduleInput = qualityGoalReadInput.extend({
  expectedDefinitionVersion: z.int().min(1).max(2147483647),
  expectedScheduleVersion: z.int().min(0).max(2147483646),
  mode: z.enum(["off", "daily", "weekly"]),
  confirmedByUser: z.literal(true),
});
const scheduleView = z
  .strictObject({
    version: z.int().min(1).max(2147483647),
    definitionVersion: z.int().min(1).max(2147483647),
    intervalDays: z.union([z.literal(1), z.literal(7)]),
    status: z.enum(["enabled", "disabled", "suspended"]),
    reason: z.enum([
      "configured",
      "disabled",
      "authority-changed",
      "goal-changed",
      "profile-changed",
      "restored",
      "interrupted",
    ]),
    nextDueAtMs: z.int().min(1).max(Number.MAX_SAFE_INTEGER).nullable(),
  })
  .refine((v) => (v.status === "enabled") === (v.nextDueAtMs !== null));
export const qualityGoalScheduleOutput = z
  .strictObject({
    state: z.enum(["schedule", "configured"]),
    goalId,
    runnerAvailable: z.boolean(),
    schedule: scheduleView.nullable(),
  })
  .refine((v) => v.state !== "configured" || v.schedule !== null);
const noticePreferenceView = z.strictObject({
  mode: z.enum(["none", "internal"]),
  version: z.int().min(0).max(2147483647),
});
export const qualityGoalNoticePreferenceInput = qualityGoalReadInput.extend({
  expectedVersion: z.int().min(0).max(2147483646),
  mode: z.enum(["none", "internal"]),
  confirmedByUser: z.literal(true),
});
export const qualityGoalNoticePreferenceOutput = z.strictObject({
  state: z.literal("preference"),
  goalId,
  preference: noticePreferenceView,
});
export const qualityGoalNoticeListInput = z.strictObject({
  sources: sources.nullable(),
  page: z.int().min(1).max(25),
  unreadOnly: z.boolean(),
});
export const qualityGoalNoticeMarkInput = z.strictObject({
  id: z.uuid(),
  sources: sources.nullable(),
});
export const qualityGoalMcpNoticeListInput = qualityGoalNoticeListInput.extend({
  sources,
});
export const qualityGoalMcpNoticeMarkInput = qualityGoalNoticeMarkInput.extend({
  sources,
});
const noticeView = z
  .strictObject({
    id: z.uuid(),
    goalId,
    definitionVersion: z.int().min(1).max(2147483647),
    code: z.enum(["goal-met", "profile-changed", "group-changed"]),
    observedAtMs: z.int().positive(),
    readAtMs: z.int().positive().nullable(),
  })
  .refine((v) => v.readAtMs === null || v.readAtMs >= v.observedAtMs);
export const qualityGoalNoticeListOutput = z
  .strictObject({
    state: z.literal("notices"),
    page: z.int().min(1).max(25),
    total: z.int().min(0).max(500),
    unread: z.int().min(0).max(500),
    notices: z.array(noticeView).max(20),
  })
  .refine(
    (v) =>
      v.notices.length ===
        Math.min(20, Math.max(0, v.total - (v.page - 1) * 20)) &&
      new Set(v.notices.map((n) => n.id)).size === v.notices.length,
  );
export const qualityGoalNoticeMarkOutput = z.strictObject({
  state: z.literal("marked"),
  id: z.uuid(),
  readAtMs: z.int().positive(),
});
const progress = z
  .strictObject({
    evaluatedAt: z.iso.datetime(),
    total: z.int().min(1).max(25),
    met: z.int().min(0).max(25),
    notMet: z.int().min(0).max(25),
    unknown: z.int().min(0).max(25),
    profileChanged: z.int().min(0).max(25),
  })
  .refine((p) => p.met + p.notMet + p.unknown + p.profileChanged === p.total);
export const qualityGoalRecommendation = z.enum([
  "review-membership",
  "review-profile",
  "paused",
  "evaluate",
  "verify-unknown",
  "inspect-unmet",
  "observed-met",
]);
export function recommendQualityGoal(
  value: Pick<Definition, "group" | "status" | "progress">,
): z.infer<typeof qualityGoalRecommendation> {
  if (value.group?.state === "review-required") return "review-membership";
  if (value.progress && value.progress.profileChanged > 0)
    return "review-profile";
  if (value.status === "paused") return "paused";
  if (!value.progress) return "evaluate";
  if (value.progress.unknown > 0) return "verify-unknown";
  return value.progress.notMet > 0 ? "inspect-unmet" : "observed-met";
}
export const qualityGoalView = z
  .strictObject({
    id: goalId,
    status: z.enum(["active", "paused"]),
    canEdit: z.boolean(),
    version: z.int().min(1).max(2_147_483_647),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    criterion: privateQualityGoalSelection.shape.criterion,
    dueOn: privateQualityGoalSelection.shape.dueOn,
    targets: z
      .array(z.strictObject({ source, target: isolatedReleaseTarget }))
      .min(1)
      .max(25),
    progress: progress.nullable(),
    recommendation: qualityGoalRecommendation,
    group: z
      .strictObject({
        reference: qualityGoalGroupReference.refine(
          confirmedQualityGoalGroupReference,
        ),
        state: z.enum(["reviewed", "review-required"]),
        checkedAtMs: z.int().positive(),
      })
      .optional(),
    basis: z.literal("exact-selected-targets-native-declarations"),
    diskEvidence: z.literal("not-checked"),
    actionability: z.literal("not-established"),
  })
  .refine(
    (v) =>
      (v.progress === null || v.progress.total === v.targets.length) &&
      (!v.group || groupTargetsMatch(v.group.reference, v.targets)),
  );
export const qualityGoalCreatedOutput = z.strictObject({
  state: z.literal("created"),
  goalId,
  version: z.literal(1),
});
export const qualityGoalVisibleOutput = z.strictObject({
  state: z.literal("visible"),
  goal: qualityGoalView,
});
export const qualityGoalListedOutput = z
  .strictObject({
    state: z.literal("listed"),
    page: z.int().min(1).max(100),
    total: z.int().min(0).max(100),
    canEdit: z.boolean(),
    goals: z.array(qualityGoalView).max(20),
  })
  .refine(
    (v) =>
      v.goals.length ===
        Math.min(20, Math.max(0, v.total - (v.page - 1) * 20)) &&
      new Set(v.goals.map((g) => g.id)).size === v.goals.length,
  );
export const qualityGoalManagedOutput = z.strictObject({
  state: z.enum(["updated", "deleted"]),
  id: goalId,
  version: z.int().min(1).max(2147483647),
});
export function matchesQualityGoalSources(
  goal: z.infer<typeof qualityGoalView>,
  selected: string[],
) {
  const actual = new Set(goal.targets.map((t) => t.source));
  return (
    actual.size === selected.length && selected.every((s) => actual.has(s))
  );
}
const unavailable = { state: "unavailable" as const };
function redact(value: Definition) {
  const p = value.progress;
  const result = qualityGoalView.safeParse({
    id: value.id,
    status: value.status,
    canEdit: value.canEdit,
    version: value.version,
    createdAt: new Date(value.createdAtMs).toISOString(),
    updatedAt: new Date(value.updatedAtMs).toISOString(),
    criterion: value.criterion,
    dueOn: value.dueOn,
    ...(value.group ? { group: value.group } : {}),
    targets: value.targets.map(({ source, target }) => ({ source, target })),
    progress:
      p === null
        ? null
        : {
            evaluatedAt: new Date(p.evaluatedAtMs).toISOString(),
            total: p.total,
            met: p.met,
            notMet: p.notMet,
            unknown: p.unknown,
            profileChanged: p.profileChanged,
          },
    recommendation: recommendQualityGoal(value),
    basis: "exact-selected-targets-native-declarations",
    diskEvidence: "not-checked",
    actionability: "not-established",
  });
  return result.success ? result.data : null;
}
function sameSources(value: Definition, selected: string[]) {
  const actual = new Set(value.targets.map((x) => x.source));
  return (
    actual.size === selected.length && selected.every((s) => actual.has(s))
  );
}
const live = async (p: Permission) => {
  try {
    return !p.signal.aborted && (await p.stillSignedIn()) && !p.signal.aborted;
  } catch {
    return false;
  }
};
let activeGoalObservation = false;

/** Active-only, read-only Arr observations. Local goal CRUD is separately
 * confirmed. Both Web and OAuth adapters must derive authorization from the
 * current session and exact scopes, never from supplied goal payload fields. */
export function createPrivateLibraryQualityGoals(
  options: ReadOptions & {
    store: ReadOptions["store"] & Store;
    qualityGoalSchedulerAvailable?: () => boolean;
    productionSingleFilmGoals?: boolean;
    productionMultiFilmGoals?: boolean;
    productionSeriesAggregateGoalSchedules?: boolean;
    productionSeriesAggregateGoals?: boolean;
    productionSeriesGoals?: boolean;
    productionNamedFilmGoals?: boolean;
    productionNamedGoalSchedules?: boolean;
    productionMultiFilmGoalSchedules?: boolean;
  },
) {
  const active = createPrivateRead(options);
  const groupLimit = (p: Permission, source: string | undefined) => {
    if (
      !options.productionMultiFilmGoals ||
      p.productionGroupGoals !== true ||
      p.customRead ||
      !source
    )
      return 1;
    const pin = options.approval.find(source);
    return pin &&
      pin.allowPlainHttp !== true &&
      pin.baseUrl.startsWith("https://")
      ? 10
      : 1;
  };
  const admitsSeriesSource = (p: Permission, source: string | undefined) => {
    if (
      !options.productionSeriesGoals ||
      p.productionSeriesGoals !== true ||
      p.customRead ||
      !source
    )
      return false;
    const pin = options.approval.find(source);
    return (
      !!pin && pin.allowPlainHttp !== true && pin.baseUrl.startsWith("https://")
    );
  };
  const admitsNamedFilmSource = (p: Permission, source: string | undefined) => {
    if (
      !options.productionNamedFilmGoals ||
      p.productionNamedFilmGoals !== true ||
      p.customRead ||
      !source
    )
      return false;
    const pin = options.approval.find(source);
    return (
      !!pin && pin.allowPlainHttp !== true && pin.baseUrl.startsWith("https://")
    );
  };
  const admitsNamedReference = (
    p: Permission,
    ref: z.infer<typeof qualityGoalGroupReference>,
  ) =>
    ref.kind === "sonarr-series"
      ? admitsSeriesSource(p, ref.source)
      : isProductionSonarrAggregateReference(ref)
        ? options.productionSeriesAggregateGoals === true &&
          p.productionSeriesAggregateGoals === true &&
          admitsSeriesSource(p, ref.source)
        : isProductionRadarrNamedReference(ref) &&
          admitsNamedFilmSource(p, ref.source);
  const namedSelection = (
    p: Permission,
    ref: z.infer<typeof qualityGoalGroupReference>,
    targets: unknown,
  ) =>
    admitsNamedReference(p, ref) &&
    (ref.kind === "sonarr-series"
      ? isProductionSonarrSeriesSelection(ref, targets)
      : isProductionSonarrAggregateReference(ref)
        ? isProductionSonarrAggregateSelection(ref, targets)
        : isProductionRadarrNamedSelection(ref, targets));
  const namedGoal = (d: Pick<Definition, "targets" | "group">, p: Permission) =>
    !!d.group &&
    namedSelection(
      p,
      d.group.reference,
      d.targets.map(({ source, target }) => ({ source, target })),
    );
  const distinctExplicitFilms = (
    targets: readonly {
      source: string;
      target: z.infer<typeof isolatedReleaseTarget>;
    }[],
  ) => {
    const native = new Set<number>(),
      canonical = new Set<number>();
    return targets.every((t) => {
      if (
        t.target.kind !== "film" ||
        t.source !== targets[0]?.source ||
        native.has(t.target.movieId) ||
        canonical.has(t.target.tmdbId)
      )
        return false;
      native.add(t.target.movieId);
      canonical.add(t.target.tmdbId);
      return true;
    });
  };
  const singleFilm = (d: Pick<Definition, "targets" | "group">) =>
    !d.group && d.targets.length === 1 && d.targets[0]?.target.kind === "film";
  const permitted = (d: Pick<Definition, "targets" | "group">, p: Permission) =>
    !options.productionSingleFilmGoals ||
    (!d.group &&
      d.targets.length >= 1 &&
      d.targets.length <= groupLimit(p, d.targets[0]?.source) &&
      distinctExplicitFilms(d.targets)) ||
    namedGoal(d, p);
  const schedulePermitted = (
    d: Pick<Definition, "targets" | "group">,
    p: Permission,
  ) =>
    permitted(d, p) &&
    (!options.productionSingleFilmGoals ||
      singleFilm(d) ||
      (!d.group &&
        options.productionMultiFilmGoalSchedules === true &&
        p.productionGroupGoals === true) ||
      (options.productionNamedGoalSchedules === true &&
        p.productionNamedGoalSchedules === true &&
        !!d.group &&
        (!isProductionSonarrAggregateReference(d.group.reference) ||
          (options.productionSeriesAggregateGoalSchedules === true &&
            p.productionSeriesAggregateGoalSchedules === true)) &&
        namedGoal(d, p)));
  type Entry = z.infer<typeof privateQualityGoalSelection>["targets"][number];
  async function observe(actor: string, entry: Entry, permission: Permission) {
    const value = await active(
      actor,
      entry.source,
      permission,
      async (read, input, permit, revision) => {
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") return null;
        const evidence = await createVerifiedPrivateQualityAssessmentReader(
          read,
        )(input, permit, entry);
        return evidence.state === "observed" ? { evidence, revision } : null;
      },
    );
    return value.state === "available" ? value.value : null;
  }
  async function sampleGroup(
    actor: string,
    reference: z.infer<typeof qualityGoalGroupReference>,
    permission: Permission,
    guard?: (actor: string, source: string, revision: string) => boolean,
    existingGoal = false,
    expectedListIds?: number[],
    expectedMixed?: { films: number[]; series: number[] },
  ): Promise<{
    preview: z.infer<typeof qualityGoalGroupPreviewOutput>;
    revisions: Record<string, string>;
  } | null> {
    if (reference.kind === "mixed-personal-list") {
      const expectedKind = (sourceId: string) =>
        sourceId === reference.filmSource
          ? "Radarr"
          : sourceId === reference.seriesSource
            ? "Sonarr"
            : null;
      const result = await observeMixedQualityGoalList(
        reference,
        {
          canContinue: () => live(permission),
          read: async (sourceId, listId) => {
            const value = await active(
              actor,
              sourceId,
              permission,
              async (_read, input, permit, revision) => {
                if (
                  input.kind !== expectedKind(sourceId) ||
                  (guard && !guard(actor, sourceId, revision))
                )
                  return null;
                const snapshot = await readOwnedQualityGoalMembership(
                  async (page) =>
                    (await permit.canContinue())
                      ? options.store.runLibraryPersonalList(
                          actor,
                          "read",
                          {
                            source: sourceId,
                            revision,
                            listId,
                            page,
                          },
                          ...customPreferenceReadArgs(permission.customRead),
                        )
                      : null,
                  listId,
                );
                return (await permit.canContinue()) &&
                  (!guard || guard(actor, sourceId, revision))
                  ? { snapshot, revision }
                  : null;
              },
            );
            return value.state === "available" ? value.value : null;
          },
          preview: async (ref, expectedRevision, readList) => {
            const value = await active(
              actor,
              ref.source,
              permission,
              async (read, input, permit, revision) => {
                if (
                  revision !== expectedRevision ||
                  input.kind !== expectedKind(ref.source) ||
                  (guard && !guard(actor, ref.source, revision))
                )
                  return null;
                const preview = await observeQualityGoalGroup(
                  read,
                  input,
                  permit,
                  ref,
                  readList,
                  existingGoal,
                );
                return (await permit.canContinue()) &&
                  (!guard || guard(actor, ref.source, revision))
                  ? preview
                  : null;
              },
            );
            return value.state === "available" ? value.value : null;
          },
        },
        expectedMixed,
      );
      if (!("reference" in result)) return null;
      const { revisions, ...preview } = result as typeof result & {
        revisions?: { film: string; series: string };
      };
      const parsed = qualityGoalGroupPreviewOutput.safeParse(preview);
      return parsed.success
        ? {
            preview: parsed.data,
            revisions: revisions
              ? {
                  [reference.filmSource]: revisions.film,
                  [reference.seriesSource]: revisions.series,
                }
              : {},
          }
        : null;
    }
    const value = await active(
      actor,
      reference.source,
      permission,
      async (read, input, permit, revision) => {
        if (guard && !guard(actor, reference.source, revision)) return null;
        const preview = await observeQualityGoalGroup(
          read,
          input,
          permit,
          reference,
          reference.kind === "radarr-personal-list" ||
            reference.kind === "sonarr-personal-list"
            ? () =>
                readOwnedGoalList(
                  async (page) =>
                    (await permit.canContinue())
                      ? options.store.runLibraryPersonalList(
                          actor,
                          "read",
                          {
                            source: reference.source,
                            revision,
                            listId: reference.listId,
                            page,
                          },
                          ...customPreferenceReadArgs(permission.customRead),
                        )
                      : null,
                  reference.listId,
                  reference.kind === "sonarr-personal-list" ? "series" : "film",
                )
            : undefined,
          existingGoal,
          expectedListIds,
        );
        return !guard || guard(actor, reference.source, revision)
          ? { preview, revisions: { [reference.source]: revision } }
          : null;
      },
      // A complete aggregate has two membership checks and one exact sample
      // per series. Use the existing bounded preparation class, while the
      // outer operation still has its 25-second absolute deadline.
      reference.kind === "sonarr-instance" ||
        reference.kind === "sonarr-personal-list"
        ? "interactive-preparation"
        : "standard",
    );
    return value.state === "available" ? value.value : null;
  }
  const budget = (p: Permission) => ({
    ...p,
    signal: AbortSignal.any([p.signal, AbortSignal.timeout(25_000)]),
  });
  return {
    async previewGroup(
      actor: string,
      raw: unknown,
      p: Permission,
      guard?: (actor: string, source: string, revision: string) => boolean,
    ) {
      const q = qualityGoalGroupReference.safeParse(raw);
      if (
        !q.success ||
        activeGoalObservation ||
        (options.productionSingleFilmGoals &&
          !admitsNamedReference(p, q.data)) ||
        !(await live(p))
      )
        return unavailable;
      activeGoalObservation = true;
      try {
        const sample = await sampleGroup(actor, q.data, budget(p), guard);
        const result = qualityGoalGroupPreviewOutput.safeParse(sample?.preview);
        return result.success && (await live(p)) ? result.data : unavailable;
      } catch {
        return unavailable;
      } finally {
        activeGoalObservation = false;
      }
    },
    async noticePreference(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: ReadAuth,
    ) {
      const q = qualityGoalReadInput.safeParse(input);
      if (!q.success || !(await live(p))) return unavailable;
      try {
        const d = await options.store.loadLibraryQualityGoal(
          actor,
          q.data.goalId,
          p.customRead
            ? { ...authorization, customRead: p.customRead }
            : authorization,
        );
        if (
          d.state !== "loaded" ||
          !schedulePermitted(d.definition, p) ||
          !sameSources(d.definition, q.data.sources)
        )
          return unavailable;
        const r = await options.store.readLibraryQualityGoalNoticePreference(
          actor,
          q.data.goalId,
          p.customRead
            ? { ...authorization, customRead: p.customRead }
            : authorization,
          q.data.sources,
        );
        if (r.state !== "preference" || !(await live(p))) return unavailable;
        const parsed = qualityGoalNoticePreferenceOutput.safeParse({
          ...r,
          goalId: q.data.goalId,
        });
        return parsed.success ? parsed.data : unavailable;
      } catch {
        return unavailable;
      }
    },
    async setNoticePreference(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: WriteAuth,
    ) {
      const q = qualityGoalNoticePreferenceInput.safeParse(input);
      if (!q.success || !(await live(p))) return unavailable;
      try {
        const d = await options.store.loadLibraryQualityGoal(
          actor,
          q.data.goalId,
          authorization,
        );
        if (
          d.state !== "loaded" ||
          !schedulePermitted(d.definition, p) ||
          !sameSources(d.definition, q.data.sources) ||
          !d.definition.canEdit
        )
          return unavailable;
        const r = await options.store.setLibraryQualityGoalNoticePreference(
          actor,
          {
            goalId: q.data.goalId,
            expectedVersion: q.data.expectedVersion,
            mode: q.data.mode,
            confirmedByUser: q.data.confirmedByUser,
          },
          authorization,
        );
        if (r.state !== "preference" || !(await live(p))) return unavailable;
        const parsed = qualityGoalNoticePreferenceOutput.safeParse({
          ...r,
          goalId: q.data.goalId,
        });
        return parsed.success ? parsed.data : unavailable;
      } catch {
        return unavailable;
      }
    },
    async notices(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: ReadAuth,
    ) {
      const q = qualityGoalNoticeListInput.safeParse(input);
      if (!q.success || !(await live(p))) return unavailable;
      try {
        const r = await options.store.listLibraryQualityGoalNotices(
          actor,
          q.data,
          p.customRead
            ? { ...authorization, customRead: p.customRead }
            : authorization,
        );
        if (!(await live(p))) return unavailable;
        const parsed = qualityGoalNoticeListOutput.safeParse(r);
        return parsed.success &&
          parsed.data.page === q.data.page &&
          (!q.data.unreadOnly ||
            parsed.data.notices.every((n) => n.readAtMs === null))
          ? parsed.data
          : unavailable;
      } catch {
        return unavailable;
      }
    },
    async markNotice(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: WriteAuth,
    ) {
      const q = qualityGoalNoticeMarkInput.safeParse(input);
      if (!q.success || !(await live(p))) return unavailable;
      try {
        const r = await options.store.markLibraryQualityGoalNotice(
          actor,
          q.data,
          authorization,
        );
        if (!(await live(p))) return unavailable;
        const parsed = qualityGoalNoticeMarkOutput.safeParse(r);
        return parsed.success && parsed.data.id === q.data.id
          ? parsed.data
          : unavailable;
      } catch {
        return unavailable;
      }
    },
    async schedule(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: ReadAuth,
    ) {
      const q = qualityGoalReadInput.safeParse(input);
      if (!q.success || !(await live(p))) return unavailable;
      try {
        const d = await options.store.loadLibraryQualityGoal(
          actor,
          q.data.goalId,
          p.customRead
            ? { ...authorization, customRead: p.customRead }
            : authorization,
        );
        if (
          d.state !== "loaded" ||
          !schedulePermitted(d.definition, p) ||
          !sameSources(d.definition, q.data.sources)
        )
          return unavailable;
        const r = await options.store.readLibraryQualityGoalSchedule(
          actor,
          q.data.goalId,
          p.customRead
            ? { ...authorization, customRead: p.customRead }
            : authorization,
        );
        if (r.state !== "schedule" || !(await live(p))) return unavailable;
        const parsed = qualityGoalScheduleOutput.safeParse({
          ...r,
          goalId: q.data.goalId,
          runnerAvailable: options.qualityGoalSchedulerAvailable?.() === true,
        });
        return parsed.success ? parsed.data : unavailable;
      } catch {
        return unavailable;
      }
    },
    async configureSchedule(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: WriteAuth,
    ) {
      const q = qualityGoalScheduleInput.safeParse(input);
      if (
        !q.success ||
        !(await live(p)) ||
        (q.data.mode !== "off" &&
          options.qualityGoalSchedulerAvailable?.() !== true)
      )
        return unavailable;
      try {
        const d = await options.store.loadLibraryQualityGoal(
          actor,
          q.data.goalId,
          authorization,
        );
        if (
          d.state !== "loaded" ||
          !schedulePermitted(d.definition, p) ||
          !sameSources(d.definition, q.data.sources) ||
          d.definition.version !== q.data.expectedDefinitionVersion ||
          !d.definition.canEdit
        )
          return unavailable;
        const mutation = {
          goalId: q.data.goalId,
          expectedDefinitionVersion: q.data.expectedDefinitionVersion,
          expectedScheduleVersion: q.data.expectedScheduleVersion,
          mode: q.data.mode,
          confirmedByUser: q.data.confirmedByUser,
        };
        const r = await options.store.configureLibraryQualityGoalSchedule(
          actor,
          mutation,
          authorization,
        );
        if (r.state !== "configured" || !(await live(p))) return unavailable;
        const parsed = qualityGoalScheduleOutput.safeParse({
          ...r,
          goalId: q.data.goalId,
          runnerAvailable: options.qualityGoalSchedulerAvailable?.() === true,
        });
        return parsed.success ? parsed.data : unavailable;
      } catch {
        return unavailable;
      }
    },
    async create(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: MutationAuth,
    ) {
      const q = qualityGoalCreateInput.safeParse(input);
      if (
        !q.success ||
        (options.productionSingleFilmGoals &&
          (q.data.group
            ? !namedSelection(p, q.data.group, q.data.targets)
            : q.data.targets.length >
                groupLimit(p, q.data.targets[0]?.source) ||
              !distinctExplicitFilms(q.data.targets))) ||
        activeGoalObservation ||
        !(await live(p))
      )
        return unavailable;
      activeGoalObservation = true;
      try {
        const permission = budget(p),
          evidence = [],
          revisions: string[] = [];
        const firstGroup = q.data.group
          ? await sampleGroup(actor, q.data.group, permission)
          : null;
        if (
          q.data.group &&
          (!firstGroup ||
            firstGroup.preview.state !== "observed" ||
            !matchesQualityGoalGroupReference(
              q.data.group,
              firstGroup.preview.reference,
            ) ||
            !sameQualityGoalGroupTargets(
              firstGroup.preview.targets,
              q.data.targets,
            ))
        )
          return unavailable;
        for (const entry of q.data.targets) {
          if (!(await live(permission))) return unavailable;
          const sample = await observe(actor, entry, permission);
          if (!sample) return unavailable;
          evidence.push(sample.evidence);
          revisions.push(sample.revision);
        }
        if (!(await live(permission))) return unavailable;
        if (q.data.group) {
          const last = await sampleGroup(actor, q.data.group, permission);
          if (
            !last ||
            last.preview.state !== "observed" ||
            !matchesQualityGoalGroupReference(
              q.data.group,
              last.preview.reference,
            ) ||
            !sameQualityGoalGroupTargets(
              last.preview.targets,
              q.data.targets,
            ) ||
            revisions.some((r, i) => {
              const source = q.data.targets[i]!.source;
              return (
                r !== last.revisions[source] ||
                r !== firstGroup?.revisions[source]
              );
            })
          )
            return unavailable;
        }
        const { confirmedByUser: _, group, ...selection } = q.data;
        void _;
        if (group && !confirmedQualityGoalGroupReference(group))
          return unavailable;
        const now = Date.now(),
          definition = preparePrivateQualityGoal(selection, evidence, now);
        if (!definition) return unavailable;
        return await options.store.createLibraryQualityGoal(
          actor,
          {
            criterion: definition.selection.criterion,
            dueOn: definition.selection.dueOn,
            preparedAtMs: now,
            ...(group ? { group } : {}),
            targets: definition.targets.map((entry, i) => ({
              ...entry,
              activationId: null,
              sourceRevision: revisions[i]!,
            })),
          },
          authorization,
        );
      } catch {
        return unavailable;
      } finally {
        activeGoalObservation = false;
      }
    },
    async read(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: ReadAuth,
    ) {
      const q = qualityGoalReadInput.safeParse(input);
      if (!q.success || !(await live(p))) return unavailable;
      const value = await options.store.loadLibraryQualityGoal(
        actor,
        q.data.goalId,
        p.customRead
          ? { ...authorization, customRead: p.customRead }
          : authorization,
      );
      if (
        value.state !== "loaded" ||
        value.definition.id !== q.data.goalId ||
        !permitted(value.definition, p) ||
        !sameSources(value.definition, q.data.sources) ||
        !(await live(p))
      )
        return unavailable;
      const view = redact(value.definition);
      return view ? { state: "visible" as const, goal: view } : unavailable;
    },
    async headers(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: { sessionDigest: Uint8Array },
    ) {
      const q = qualityGoalHeadersInput.safeParse(input);
      if (!q.success || !(await live(p))) return unavailable;
      const raw = await options.store.listOwnedLibraryQualityGoalHeaders(
        actor,
        q.data,
        authorization,
      );
      const out = qualityGoalHeadersOutput.safeParse(raw);
      return out.success && out.data.page === q.data.page && (await live(p))
        ? out.data
        : unavailable;
    },
    async list(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: ReadAuth,
    ) {
      const q = qualityGoalListInput.safeParse(input);
      if (!q.success || !(await live(p))) return unavailable;
      const max = groupLimit(
        p,
        q.data.sources.length === 1 ? q.data.sources[0] : undefined,
      );
      const authority = p.customRead
        ? { ...authorization, customRead: p.customRead }
        : authorization;
      const selectedSource =
        q.data.sources.length === 1 ? q.data.sources[0] : undefined;
      const includeSeries = admitsSeriesSource(p, selectedSource),
        includeFilmRefs = admitsNamedFilmSource(p, selectedSource),
        includeSeriesAggregates =
          includeSeries &&
          options.productionSeriesAggregateGoals === true &&
          p.productionSeriesAggregateGoals === true;
      const value = options.productionSingleFilmGoals
        ? await options.store.listLibraryQualityGoals(
            actor,
            q.data,
            authority,
            true,
            max,
            ...(includeSeriesAggregates
              ? ([includeSeries, includeFilmRefs, true] as const)
              : includeFilmRefs
                ? ([includeSeries, true] as const)
                : includeSeries
                  ? ([true] as const)
                  : []),
          )
        : await options.store.listLibraryQualityGoals(actor, q.data, authority);
      if (
        value.state !== "listed" ||
        value.page !== q.data.page ||
        value.total < 0 ||
        value.total > 100 ||
        value.definitions.length > 20 ||
        value.definitions.some(
          (d) =>
            !permitted(d, p) ||
            d.targets.some((t) => !q.data.sources.includes(t.source)),
        ) ||
        !(await live(p))
      )
        return unavailable;
      const goals = value.definitions.map(redact);
      if (goals.some((g) => g === null)) return unavailable;
      return {
        state: "listed" as const,
        page: value.page,
        total: value.total,
        canEdit: value.canEdit,
        goals: goals.filter((g) => g !== null),
      };
    },
    async refresh(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: MutationAuth,
    ) {
      const q = qualityGoalRefreshInput.safeParse(input);
      if (!q.success || activeGoalObservation || !(await live(p)))
        return unavailable;
      activeGoalObservation = true;
      try {
        const value = await options.store.loadLibraryQualityGoal(
          actor,
          q.data.goalId,
          authorization,
        );
        if (
          value.state !== "loaded" ||
          value.definition.id !== q.data.goalId ||
          !permitted(value.definition, p) ||
          value.definition.status !== "active" ||
          value.definition.version !== q.data.expectedVersion ||
          !sameSources(value.definition, q.data.sources) ||
          !(await live(p))
        )
          return unavailable;
        const d = value.definition,
          permission = budget(p),
          evidence = [];
        if (d.group?.state === "review-required") return unavailable;
        const checkedGroup = async () => {
          if (!d.group) return "matched" as const;
          const sample = await sampleGroup(
            actor,
            d.group.reference,
            permission,
            undefined,
            true,
            d.group.reference.kind === "radarr-personal-list"
              ? d.targets.map((t) =>
                  t.target.kind === "film" ? t.target.tmdbId : 0,
                )
              : undefined,
            d.group.reference.kind === "mixed-personal-list"
              ? {
                  films: d.targets.flatMap((t) =>
                    t.target.kind === "film" ? [t.target.tmdbId] : [],
                  ),
                  series: d.group.reference.series.map((r) => r.tvdbId),
                }
              : undefined,
          );
          if (
            !sample ||
            sample.preview.state === "unavailable" ||
            d.targets.some(
              (t) => t.sourceRevision !== sample.revisions[t.source],
            )
          )
            return "unavailable" as const;
          return sample.preview.state === "observed" &&
            matchesQualityGoalGroupReference(
              d.group.reference,
              sample.preview.reference,
            ) &&
            sameQualityGoalGroupTargets(sample.preview.targets, d.targets)
            ? ("matched" as const)
            : ("changed" as const);
        };
        const markChanged = async () => {
          const checkedAtMs = Date.now();
          if (!(await live(permission))) return unavailable;
          const saved = await options.store.recordLibraryQualityGoalProgress(
            actor,
            d.id,
            {
              progress: null,
              groupCheck: {
                state: "changed",
                definitionVersion: d.version,
                checkedAtMs,
              },
            },
            authorization,
          );
          if (saved.state !== "review-required" || !(await live(permission)))
            return unavailable;
          const view = redact({
            ...d,
            group: { ...d.group!, state: "review-required", checkedAtMs },
          });
          return view ? { state: "visible" as const, goal: view } : unavailable;
        };
        const firstGroup = await checkedGroup();
        if (firstGroup === "unavailable") return unavailable;
        if (firstGroup === "changed") return await markChanged();
        for (const entry of d.targets) {
          if (!(await live(permission))) return unavailable;
          const sample = await observe(
            actor,
            { source: entry.source, target: entry.target },
            permission,
          );
          // A missing observation stays unknown, not a declaration of failure.
          if (sample && sample.revision !== entry.sourceRevision)
            return unavailable;
          evidence.push(sample?.evidence ?? { state: "unavailable" });
        }
        if (!(await live(permission))) return unavailable;
        const now = Date.now(),
          result = projectPrivateQualityGoalProgress(
            {
              selection: { criterion: d.criterion, dueOn: d.dueOn },
              createdAt: new Date(d.createdAtMs).toISOString(),
              targets: d.targets.map(({ source, target, profileRevision }) => ({
                source,
                target,
                profileRevision,
              })),
            },
            evidence,
            now,
          );
        if (!result) return unavailable;
        const aggregate = {
          definitionVersion: d.version,
          evaluatedAtMs: now,
          total: result.total,
          met: result.met,
          notMet: result.notMet,
          unknown: result.unknown,
          profileChanged: result.profileChanged,
        };
        const saved = await options.store.recordLibraryQualityGoalProgress(
          actor,
          d.id,
          d.group
            ? {
                progress: aggregate,
                groupCheck: {
                  state: "matched",
                  definitionVersion: d.version,
                  checkedAtMs: now,
                },
              }
            : aggregate,
          authorization,
        );
        if (saved.state === "review-required" && d.group) {
          const updated = await options.store.loadLibraryQualityGoal(
            actor,
            d.id,
            authorization,
          );
          if (
            updated.state !== "loaded" ||
            updated.definition.group?.state !== "review-required" ||
            !(await live(permission))
          )
            return unavailable;
          const view = redact(updated.definition);
          return view ? { state: "visible" as const, goal: view } : unavailable;
        }
        if (saved.state !== "recorded") return unavailable;
        if (!(await live(p))) return unavailable;
        const view = redact({
          ...d,
          progress: saved.progress,
          ...(d.group ? { group: { ...d.group, checkedAtMs: now } } : {}),
        });
        return view ? { state: "visible" as const, goal: view } : unavailable;
      } catch {
        return unavailable;
      } finally {
        activeGoalObservation = false;
      }
    },
    async manage(
      actor: string,
      input: unknown,
      p: Permission,
      authorization: MutationAuth,
    ) {
      const q = qualityGoalManageInput.safeParse(input);
      if (!q.success || !(await live(p))) return unavailable;
      // OAuth is source-scoped even for local management. Web owners can pause
      // or delete a previously known goal when a source becomes unavailable.
      if (
        options.productionSingleFilmGoals ||
        !("sessionDigest" in authorization) ||
        "customRead" in authorization ||
        q.data.action === "resume"
      ) {
        const value = await options.store.loadLibraryQualityGoal(
          actor,
          q.data.goalId,
          authorization,
        );
        if (
          value.state !== "loaded" ||
          !permitted(value.definition, p) ||
          !sameSources(value.definition, q.data.sources) ||
          !(await live(p))
        )
          return unavailable;
      }
      return options.store.manageLibraryQualityGoal(
        actor,
        {
          id: q.data.goalId,
          action: q.data.action,
          expectedVersion: q.data.expectedVersion,
        },
        authorization,
      );
    },
  };
}
