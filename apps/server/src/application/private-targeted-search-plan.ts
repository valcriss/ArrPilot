import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  isolatedReleaseTarget,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";
// Minimal structural view of the native wanted projection; no schema cycle.
type Wanted = {
  kind: "sonarr" | "radarr";
  mode: "missing" | "cutoff";
  monitored: boolean;
  page: number;
  observedAt: string;
  rows: readonly {
    media: (
      | { kind: "movie"; movieId: number; tmdbId?: number | undefined }
      | {
          kind: "episode";
          seriesId: number;
          episodeId: number;
          seasonNumber: number;
          episodeNumber: number;
        }
    ) & { qualityProfileId: number | null };
    monitored: boolean;
    declaredFile: "absent" | "present";
    lastSearchAt: string | null;
  }[];
  triage?:
    | { queueTotalRecords: number | null; queueRowsObserved: number | null }
    | undefined;
  selectionPreview?:
    | {
        items: readonly (
          | { state: "not-visible-on-page"; target: IsolatedReleaseTarget }
          | {
              state: "reviewed";
              target: IsolatedReleaseTarget;
              eligibility: string;
              queueRelation: string;
              declaredFile: "absent" | "present";
            }
        )[];
      }
    | undefined;
};
export const targetedSearchRequest = z.discriminatedUnion("stage", [
  z.strictObject({ stage: z.literal("prepare") }),
  z.strictObject({ stage: z.literal("confirm"), preparationRef: z.uuidv4() }),
]);
export type TargetedSearchRequest = z.infer<typeof targetedSearchRequest>;
const conflict = z.enum([
  "own-unresolved",
  "own-recent",
  "none-observed",
  "unavailable",
]);
const queueCoverage = z.enum([
  "complete-identities",
  "partial",
  "ambiguous",
  "unavailable",
]);
const personalExclusion = z.enum([
  "none",
  "ignored",
  "deferred",
  "not-checked",
  "unavailable",
]);
export type SearchPersonalExclusion = z.infer<typeof personalExclusion>;
const reason = z.enum([
  "not-visible",
  "not-monitored",
  "not-missing",
  "not-eligible",
  "quality-profile-unknown",
  "queue-link",
  "queue-incomplete",
  "recent-native-search",
  "native-search-clock-conflict",
  "own-command-unresolved",
  "recent-local-search",
  "journal-unavailable",
  "personal-excluded",
  "personal-check-unavailable",
]);
const item = z.strictObject({
  target: isolatedReleaseTarget,
  qualityProfileId: z.int().positive().max(2147483647).nullable(),
  lastSearchAt: z.iso.datetime().nullable(),
  localConflict: conflict,
  personalExclusion,
  reasons: z.array(reason).max(13),
});
type Item = z.infer<typeof item>;
const common = {
  scope: z.literal("explicit-targeted-search-review"),
  operation: z.literal("targeted-search"),
  nativeCommand: z.enum(["MoviesSearch", "EpisodeSearch"]),
  queueCoverage,
  items: z.array(item).min(1).max(25),
  execution: z.literal("not-authorized"),
  globalConflicts: z.literal("not-checked"),
  personalExclusions: z.enum(["not-checked", "owner-observed", "unavailable"]),
};
export const targetedSearchPlan = z.discriminatedUnion("state", [
  z.strictObject({ ...common, state: z.literal("blocked") }),
  z.strictObject({
    ...common,
    state: z.literal("prepared"),
    preparationRef: z.uuidv4(),
    expiresAt: z.iso.datetime(),
  }),
  z.strictObject({
    ...common,
    state: z.literal("confirmed-preview"),
    preparationRef: z.uuidv4(),
    expiresAt: z.iso.datetime(),
  }),
  z.strictObject({ ...common, state: z.literal("changed") }),
  z.strictObject({ ...common, state: z.literal("expired") }),
]);
export type TargetedSearchPlan = z.infer<typeof targetedSearchPlan>;
export type SearchQueueCoverage = z.infer<typeof queueCoverage>;
export type SearchLocalConflict = z.infer<typeof conflict>;
export function wantedTargetKey(target: IsolatedReleaseTarget) {
  return target.kind === "film"
    ? JSON.stringify(["film", target.movieId, target.tmdbId])
    : JSON.stringify([
        "episode",
        target.seriesId,
        target.episodeId,
        target.seasonNumber,
        target.episodeNumber,
      ]);
}
function rowFor(wanted: Wanted, target: IsolatedReleaseTarget) {
  return wanted.rows.find(({ media: m }) =>
    target.kind === "film"
      ? m.kind === "movie" &&
        m.movieId === target.movieId &&
        m.tmdbId === target.tmdbId
      : m.kind === "episode" &&
        m.seriesId === target.seriesId &&
        m.episodeId === target.episodeId &&
        m.seasonNumber === target.seasonNumber &&
        m.episodeNumber === target.episodeNumber,
  );
}
/** The plan is advisory, never command admission. Unknown native dates remain
 * unknown, the complete queue observation is instantaneous, and the ledger
 * probe reveals only the currently authenticated owner's unresolved intents. */
function items(
  wanted: Wanted,
  coverage: SearchQueueCoverage,
  conflicts: readonly SearchLocalConflict[],
  exclusions: readonly SearchPersonalExclusion[],
): Item[] {
  return (wanted.selectionPreview?.items ?? []).map((entry, i) => {
    const row = rowFor(wanted, entry.target),
      localConflict = conflicts[i] ?? "unavailable",
      personalExclusion = exclusions[i] ?? "not-checked";
    const reasons: Item["reasons"] = [];
    if (!row || entry.state !== "reviewed") reasons.push("not-visible");
    else {
      if (!row.monitored) reasons.push("not-monitored");
      if (row.declaredFile !== "absent") reasons.push("not-missing");
      if (entry.eligibility !== "eligible-metadata")
        reasons.push("not-eligible");
      if (row.media.qualityProfileId === null)
        reasons.push("quality-profile-unknown");
      if (
        entry.queueRelation === "reported-exact" ||
        entry.queueRelation === "reported-series-only"
      )
        reasons.push("queue-link");
      if (
        entry.queueRelation === "unavailable" ||
        coverage !== "complete-identities"
      )
        reasons.push("queue-incomplete");
      if (row.lastSearchAt !== null) {
        const elapsed =
          Date.parse(wanted.observedAt) - Date.parse(row.lastSearchAt);
        if (elapsed < 0) reasons.push("native-search-clock-conflict");
        else if (elapsed < 24 * 60 * 60_000)
          reasons.push("recent-native-search");
      }
    }
    if (localConflict === "own-unresolved")
      reasons.push("own-command-unresolved");
    else if (localConflict === "own-recent")
      reasons.push("recent-local-search");
    else if (localConflict === "unavailable")
      reasons.push("journal-unavailable");
    if (personalExclusion === "ignored" || personalExclusion === "deferred")
      reasons.push("personal-excluded");
    else if (personalExclusion === "unavailable")
      reasons.push("personal-check-unavailable");
    return {
      target: entry.target,
      qualityProfileId: row?.media.qualityProfileId ?? null,
      lastSearchAt: row?.lastSearchAt ?? null,
      localConflict,
      personalExclusion,
      reasons,
    };
  });
}
function candidate(
  wanted: Wanted,
  coverage: SearchQueueCoverage,
  conflicts: readonly SearchLocalConflict[],
  exclusions: readonly SearchPersonalExclusion[],
) {
  return {
    scope: "explicit-targeted-search-review" as const,
    operation: "targeted-search" as const,
    nativeCommand:
      wanted.kind === "radarr"
        ? ("MoviesSearch" as const)
        : ("EpisodeSearch" as const),
    queueCoverage: coverage,
    items: items(wanted, coverage, conflicts, exclusions),
    execution: "not-authorized" as const,
    globalConflicts: "not-checked" as const,
    personalExclusions: exclusions.includes("unavailable")
      ? ("unavailable" as const)
      : exclusions.some((x) => x !== "not-checked")
        ? ("owner-observed" as const)
        : ("not-checked" as const),
  };
}
export function validTargetedSearchPlan(
  wanted: Wanted,
  plan: TargetedSearchPlan,
) {
  if (!wanted.selectionPreview || !wanted.triage) return false;
  const t = wanted.triage;
  if (
    t.queueTotalRecords === null
      ? plan.queueCoverage !== "unavailable"
      : t.queueTotalRecords !== t.queueRowsObserved
        ? plan.queueCoverage !== "partial"
        : !["complete-identities", "ambiguous"].includes(plan.queueCoverage)
  )
    return false;
  const expected = candidate(
    wanted,
    plan.queueCoverage,
    plan.items.map((row) => row.localConflict),
    plan.items.map((row) => row.personalExclusion),
  );
  if (
    plan.nativeCommand !== expected.nativeCommand ||
    plan.personalExclusions !== expected.personalExclusions ||
    plan.items.length !== expected.items.length ||
    !plan.items.every((r, i) => {
      const x = expected.items[i]!;
      return (
        wantedTargetKey(r.target) === wantedTargetKey(x.target) &&
        r.qualityProfileId === x.qualityProfileId &&
        r.lastSearchAt === x.lastSearchAt &&
        (rowFor(wanted, r.target) !== undefined ||
          r.personalExclusion === "not-checked") &&
        JSON.stringify(r.reasons) === JSON.stringify(x.reasons)
      );
    })
  )
    return false;
  const blocked = plan.items.some((r) => r.reasons.length > 0);
  return plan.state === "blocked"
    ? blocked
    : ["prepared", "confirmed-preview"].includes(plan.state)
      ? !blocked
      : true;
}

type Context = {
  actor: string;
  scope: string;
  source: string;
  revision: string;
  writeEpoch?: string | undefined;
};
const ttl = 5 * 60_000;
/** Bounded, process-local preparation receipts. Confirmation re-observes
 * the exact requested page/target order. It never writes to the ledger,
 * invokes Arr search, creates a dispatch intent or grants a write scope. */
export function createTargetedSearchPlans(
  clock = () => performance.now(),
  wall = () => Date.now(),
) {
  const proofs = new Map<
    string,
    {
      context: string;
      fingerprint: string;
      until: number;
      expiresAt: string;
      confirmed: boolean;
      executionConsumed: boolean;
    }
  >();
  return function review(
    context: Context,
    wanted: Wanted,
    coverage: SearchQueueCoverage,
    conflicts: readonly SearchLocalConflict[],
    request: TargetedSearchRequest,
    exclusions: readonly SearchPersonalExclusion[] = conflicts.map(
      () => "not-checked",
    ),
    executionReview = false,
  ): TargetedSearchPlan | null {
    if (
      !context.scope ||
      !wanted.selectionPreview ||
      !wanted.triage ||
      conflicts.length !== wanted.selectionPreview.items.length ||
      exclusions.length !== wanted.selectionPreview.items.length
    )
      return null;
    const c = candidate(wanted, coverage, conflicts, exclusions);
    const now = clock();
    // Normalize fields used in the comparison. A changed target, profile,
    // native search date, queue count, or local conflict invalidates the plan.
    const scope = JSON.stringify([
      context.actor,
      context.scope,
      context.source,
      context.revision,
      context.writeEpoch ?? null,
    ]);
    const fingerprint = JSON.stringify([
      wanted.kind,
      wanted.mode,
      wanted.monitored,
      wanted.page,
      wanted.triage.queueTotalRecords,
      c.nativeCommand,
      c.queueCoverage,
      c.items,
    ]);
    for (const [k, v] of proofs) if (v.until <= now) proofs.delete(k);
    if (request.stage === "confirm") {
      const proof = proofs.get(request.preparationRef);
      if (
        !proof ||
        proof.context !== scope ||
        proof.executionConsumed ||
        (executionReview && (!context.writeEpoch || !proof.confirmed))
      )
        return { ...c, state: "expired" };
      if (
        proof.fingerprint !== fingerprint ||
        c.items.some((r) => r.reasons.length)
      ) {
        proofs.delete(request.preparationRef);
        return { ...c, state: "changed" };
      }
      if (executionReview) proof.executionConsumed = true;
      else proof.confirmed = true;
      return {
        ...c,
        state: "confirmed-preview",
        preparationRef: request.preparationRef,
        expiresAt: proof.expiresAt,
      };
    }
    if (c.items.some((r) => r.reasons.length))
      return { ...c, state: "blocked" };
    if (proofs.size >= 256) proofs.delete(proofs.keys().next().value!);
    const preparationRef = randomUUID(),
      expiresAt = new Date(wall() + ttl).toISOString();
    proofs.set(preparationRef, {
      context: scope,
      fingerprint,
      until: now + ttl,
      expiresAt,
      confirmed: false,
      executionConsumed: false,
    });
    return { ...c, state: "prepared", preparationRef, expiresAt };
  };
}
