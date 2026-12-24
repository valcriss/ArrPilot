import { createHash } from "node:crypto";
import { z } from "zod";
import { movieMonitoringEvidence } from "./radarr-movie-monitoring-contract.js";
import { parseEpisodeMonitoringEvidence } from "./sonarr-episode-monitoring-contract.js";

// Persistent rule planning is deliberately separate from interactive write
// approvals. The future scheduler must admit an exact creator-bound durable
// rule claim, never manufacture a browser session or reuse an OAuth token.
const id = z.int().positive().max(2147483647);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const uuid = z.uuidv4();
const ms = z.int().positive().max(8_640_000_000_000_000);
const day = 86_400_000,
  minute = 60_000,
  defaultConditionMs = 15 * minute;
const position = z.strictObject({
  seasonNumber: z.int().min(0).max(999),
  episodeNumber: z.int().min(0).max(999999),
});
const positions = z
  .array(position)
  .min(1)
  .max(20)
  .refine(
    (p) =>
      new Set(p.map((x) => x.seasonNumber + ":" + x.episodeNumber)).size ===
      p.length,
  );
const ruleTarget = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("radarr-movie"),
    nativeMovieId: id,
    tmdbId: id,
  }),
  z.strictObject({
    kind: z.literal("sonarr-series"),
    seriesId: id,
    tvdbId: id,
  }),
]);
const completionCondition = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.enum(["movie-file-present", "movie-profile-cutoff"]),
  }),
  z
    .strictObject({
      kind: z.enum(["episode-files-present", "episode-profile-cutoff"]),
      positions,
      includeSpecials: z.boolean(),
    })
    .refine(
      (c) =>
        c.includeSpecials === c.positions.some((p) => p.seasonNumber === 0),
    ),
]);
const finalPolicy = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("none") }),
  z.strictObject({ kind: z.literal("at"), atMs: ms }),
  z.strictObject({
    kind: z.literal("duration"),
    durationMs: z
      .int()
      .min(minute)
      .max(365 * day),
  }),
  z.strictObject({
    kind: z.literal("condition"),
    condition: completionCondition,
    pollMs: z
      .int()
      .min(15 * minute)
      .max(day),
  }),
]);
export const monitoringRuleDraft = z
  .strictObject({
    ruleId: uuid,
    creatorId: z.string().min(1).max(128),
    channel: z.enum(["web", "mcp"]),
    source,
    activationId: uuid,
    writeEpoch: uuid,
    revision: digest,
    target: ruleTarget,
    reviewedAtMs: ms,
    startAtMs: ms,
    desiredMonitored: z.boolean(),
    finalPolicy,
  })
  .refine((r) => {
    if (
      r.startAtMs < r.reviewedAtMs ||
      r.startAtMs - r.reviewedAtMs > 365 * day
    )
      return false;
    const f = r.finalPolicy;
    if (f.kind === "at")
      return f.atMs > r.startAtMs && f.atMs - r.startAtMs <= 365 * day;
    if (f.kind === "condition")
      return r.target.kind === "radarr-movie"
        ? f.condition.kind.startsWith("movie-")
        : f.condition.kind.startsWith("episode-");
    return true;
  });
type Draft = z.infer<typeof monitoringRuleDraft>;
const stableHash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const pos = (p: z.infer<typeof position>) =>
  p.seasonNumber + ":" + p.episodeNumber;
const observation = z.strictObject({
  source,
  activationId: uuid,
  writeEpoch: uuid,
  revision: digest,
  target: ruleTarget,
  monitored: z.boolean(),
  contextDigest: digest,
  decisionFence: digest,
  // Only a dedicated quality/profile reader may supply this proof later. File
  // presence and profile cutoff are intentionally separate, not inferred.
  condition: z.enum([
    "satisfied",
    "not-satisfied",
    "unknown",
    "not-applicable",
  ]),
});
export type MonitoringRuleObservation = z.infer<typeof observation>;
/** Radarr stable configuration excludes hasFile so a recorded condition can
 * transition without overwriting a new profile, path, tags or identity. */
export function projectMovieRuleObservation(
  draft: unknown,
  rawLiveBinding: unknown,
  rawEvidence: unknown,
  decisionFence: unknown,
  cutoffEvidence?: unknown,
): MonitoringRuleObservation | null {
  const d = monitoringRuleDraft.safeParse(draft),
    b = z
      .strictObject({
        source,
        activationId: uuid,
        writeEpoch: uuid,
        revision: digest,
      })
      .safeParse(rawLiveBinding),
    e = movieMonitoringEvidence.safeParse(rawEvidence),
    f = digest.safeParse(decisionFence);
  if (
    !d.success ||
    !e.success ||
    !f.success ||
    !b.success ||
    b.data.source !== d.data.source ||
    b.data.activationId !== d.data.activationId ||
    b.data.writeEpoch !== d.data.writeEpoch ||
    b.data.revision !== d.data.revision ||
    d.data.target.kind !== "radarr-movie" ||
    e.data.source !== d.data.source ||
    e.data.nativeMovieId !== d.data.target.nativeMovieId ||
    e.data.tmdbId !== d.data.target.tmdbId
  )
    return null;
  const v = e.data;
  const policy = d.data.finalPolicy;
  let condition: MonitoringRuleObservation["condition"] = "not-applicable";
  let profileRevision: string | null = null;
  if (policy.kind === "condition") {
    if (policy.condition.kind === "movie-file-present")
      condition =
        v.hasFile === null
          ? "unknown"
          : v.hasFile
            ? "satisfied"
            : "not-satisfied";
    else {
      // A cutoff observation must bind exactly to same source/target/profile
      // and the same complete native observation; a raw boolean is insufficient.
      const quality = z
        .strictObject({
          source,
          nativeMovieId: id,
          tmdbId: id,
          profileId: id,
          configurationDigest: digest,
          profileRevision: digest,
          hasFile: z.boolean().nullable(),
          cutoff: z.enum(["met", "not-met", "unknown"]),
        })
        .safeParse(cutoffEvidence);
      if (
        !quality.success ||
        quality.data.source !== v.source ||
        quality.data.nativeMovieId !== v.nativeMovieId ||
        quality.data.tmdbId !== v.tmdbId ||
        quality.data.profileId !== v.profileId ||
        quality.data.configurationDigest !== v.configurationDigest ||
        quality.data.hasFile !== v.hasFile
      )
        return null;
      profileRevision = quality.data.profileRevision;
      condition =
        v.hasFile === null || quality.data.cutoff === "unknown"
          ? "unknown"
          : v.hasFile && quality.data.cutoff === "met"
            ? "satisfied"
            : "not-satisfied";
    }
  }
  return observation.parse({
    source: d.data.source,
    activationId: d.data.activationId,
    writeEpoch: d.data.writeEpoch,
    revision: d.data.revision,
    target: d.data.target,
    monitored: v.monitored,
    contextDigest: stableHash([
      "rule-movie-context-v1",
      v.configurationDigest,
      v.profileId,
      profileRevision,
      v.minimumAvailability,
      [...v.tagIds].sort((a, b) => a - b),
    ]),
    decisionFence: f.data,
    condition,
  });
}
/** Stable Sonarr context includes complete episode identities and configured
 * flags, all season/future settings and profile/path/tags, but not file
 * presence or file IDs (these may be the explicitly reviewed condition).
 * New metadata or changed flags suspend rather than silently broadening scope.
 */
export function projectSeriesRuleObservation(
  draft: unknown,
  rawEvidence: unknown,
  decisionFence: unknown,
  cutoffEvidence?: unknown,
): MonitoringRuleObservation | null {
  const d = monitoringRuleDraft.safeParse(draft),
    e = parseEpisodeMonitoringEvidence(rawEvidence),
    f = digest.safeParse(decisionFence);
  if (
    !d.success ||
    !e ||
    !f.success ||
    d.data.target.kind !== "sonarr-series" ||
    e.source !== d.data.source ||
    e.activationId !== d.data.activationId ||
    e.writeEpoch !== d.data.writeEpoch ||
    e.revision !== d.data.revision ||
    e.series.id !== d.data.target.seriesId ||
    e.series.tvdbId !== d.data.target.tvdbId
  )
    return null;
  const { monitored, ...stableSeries } = e.series;
  let condition: MonitoringRuleObservation["condition"] = "not-applicable";
  let profileRevision: string | null = null;
  const policy = d.data.finalPolicy;
  if (policy.kind === "condition") {
    if (!("positions" in policy.condition)) return null;
    const picked = policy.condition.positions.map((p) =>
      e.episodes.find((x) => pos(x) === pos(p)),
    );
    if (picked.some((p) => !p)) return null;
    else if (policy.condition.kind === "episode-files-present")
      condition = picked.every((p) => p!.hasFile)
        ? "satisfied"
        : "not-satisfied";
    else {
      const quality = z
        .strictObject({
          source,
          seriesId: id,
          tvdbId: id,
          profileId: id,
          profileRevision: digest,
          revision: digest,
          episodes: z
            .array(
              z.strictObject({
                ...position.shape,
                id,
                episodeFileId: id.nullable(),
                cutoff: z.enum(["met", "not-met", "unknown"]),
              }),
            )
            .min(1)
            .max(20),
        })
        .safeParse(cutoffEvidence);
      if (
        !quality.success ||
        quality.data.source !== e.source ||
        quality.data.seriesId !== e.series.id ||
        quality.data.tvdbId !== e.series.tvdbId ||
        quality.data.profileId !== e.series.qualityProfileId ||
        quality.data.revision !== e.revision ||
        quality.data.episodes.length !== picked.length ||
        new Set(quality.data.episodes.map(pos)).size !== picked.length
      )
        return null;
      else {
        profileRevision = quality.data.profileRevision;
        const matched = picked.map((p) =>
          quality.data.episodes.find(
            (q) =>
              q.id === p!.id &&
              pos(q) === pos(p!) &&
              q.episodeFileId === p!.episodeFileId,
          ),
        );
        condition = matched.some((q) => !q || q.cutoff === "unknown")
          ? "unknown"
          : picked.every((p) => p!.hasFile) &&
              matched.every((q) => q!.cutoff === "met")
            ? "satisfied"
            : "not-satisfied";
      }
    }
  }
  return observation.parse({
    source: e.source,
    activationId: e.activationId,
    writeEpoch: e.writeEpoch,
    revision: e.revision,
    target: d.data.target,
    monitored,
    contextDigest: stableHash([
      "rule-series-context-v1",
      stableSeries,
      profileRevision,
      e.episodes.map(
        ({ id, tvdbId, seasonNumber, episodeNumber, monitored }) => ({
          id,
          tvdbId,
          seasonNumber,
          episodeNumber,
          monitored,
        }),
      ),
    ]),
    decisionFence: f.data,
    condition,
  });
}
function sameTarget(d: Draft, o: MonitoringRuleObservation) {
  return (
    d.source === o.source &&
    d.activationId === o.activationId &&
    d.writeEpoch === o.writeEpoch &&
    d.revision === o.revision &&
    JSON.stringify(d.target) === JSON.stringify(o.target)
  );
}
const boundRule = monitoringRuleDraft
  .safeExtend({
    initialMonitored: z.boolean(),
    contextDigest: digest,
    decisionFence: digest,
    reviewDigest: digest,
  })
  .refine((r) => r.initialMonitored !== r.desiredMonitored);
export type ReviewedMonitoringRule = z.infer<typeof boundRule>;
export function prepareMonitoringRule(raw: unknown, rawObservation: unknown) {
  const d = monitoringRuleDraft.safeParse(raw),
    o = observation.safeParse(rawObservation);
  if (!d.success || !o.success || !sameTarget(d.data, o.data))
    return { state: "not-verifiable" } as const;
  if (o.data.monitored === d.data.desiredMonitored)
    return { state: "already-configured" } as const;
  const base = {
    ...d.data,
    initialMonitored: o.data.monitored,
    contextDigest: o.data.contextDigest,
    decisionFence: o.data.decisionFence,
  };
  return {
    state: "review-required" as const,
    rule: boundRule.parse({
      ...base,
      reviewDigest: stableHash(["monitoring-rule-v1", base]),
    }),
    searchRequested: false as const,
    explicitConfirmationRequired: true as const,
  };
}
export function parseReviewedMonitoringRule(raw: unknown) {
  const r = boundRule.safeParse(raw);
  if (!r.success) return null;
  const { reviewDigest, ...base } = r.data;
  return stableHash(["monitoring-rule-v1", base]) === reviewDigest
    ? r.data
    : null;
}
export function monitoringRuleOperationId(
  rule: ReviewedMonitoringRule,
  phase: "start" | "restore",
) {
  const bytes = createHash("sha256")
    .update(
      JSON.stringify([
        "monitoring-rule-child-v1",
        rule.ruleId,
        rule.reviewDigest,
        phase,
      ]),
    )
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = bytes.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const running = z.discriminatedUnion("phase", [
  z.strictObject({ phase: z.literal("start"), nextCheckMs: ms }),
  z.strictObject({
    phase: z.literal("restore"),
    nextCheckMs: ms,
    startObservedAtMs: ms,
    priorOperationId: uuid,
  }),
]);
/** Pure due decision only. Requires a fresh scheduler-specific authority check
 * and persisted decision fence that excludes exactly the rule's own observed
 * start receipt. "ready" is not native dispatch permission. */
export function evaluateMonitoringRule(
  rawRule: unknown,
  rawState: unknown,
  rawObservation: unknown,
  now: unknown,
  authority:
    "authorized" | "revoked" | "source-changed" | "maintenance" | "unavailable",
) {
  const r = parseReviewedMonitoringRule(rawRule),
    state = running.safeParse(rawState),
    time = ms.safeParse(now),
    o = observation.safeParse(rawObservation);
  const suspend = (reason: string) => ({ state: "suspend" as const, reason });
  const defer = (reason: string, nextCheckMs: number) =>
    ms.safeParse(nextCheckMs).success
      ? { state: "defer" as const, reason, nextCheckMs }
      : suspend("invalid-clock");
  if (
    !r ||
    !state.success ||
    !time.success ||
    ![
      "authorized",
      "revoked",
      "source-changed",
      "maintenance",
      "unavailable",
    ].includes(authority)
  )
    return suspend("invalid-rule");
  const t = time.data,
    p = state.data;
  if (authority === "revoked" || authority === "source-changed")
    return suspend(authority);
  if (t < p.nextCheckMs) return defer("not-due", p.nextCheckMs);
  if (authority === "maintenance" || authority === "unavailable")
    return defer(authority, t + defaultConditionMs);
  if (!o.success)
    return defer("observation-unavailable", t + defaultConditionMs);
  if (
    !sameTarget(r, o.data) ||
    o.data.contextDigest !== r.contextDigest ||
    o.data.decisionFence !== r.decisionFence
  )
    return suspend("conflicting-context");
  if (p.phase === "start") {
    if (t < r.startAtMs) return defer("not-due", r.startAtMs);
    if (r.finalPolicy.kind === "at" && t >= r.finalPolicy.atMs)
      return suspend("window-elapsed");
    if (o.data.monitored !== r.initialMonitored)
      return suspend("conflicting-flag");
    if (r.finalPolicy.kind === "condition") {
      if (o.data.condition === "satisfied")
        return suspend("condition-satisfied");
      if (o.data.condition !== "not-satisfied")
        return defer("condition-unverified", t + r.finalPolicy.pollMs);
    }
    return {
      state: "ready" as const,
      phase: p.phase,
      operationId: monitoringRuleOperationId(r, p.phase),
      before: r.initialMonitored,
      after: r.desiredMonitored,
      searchRequested: false as const,
    };
  }
  if (
    p.startObservedAtMs < r.startAtMs ||
    p.startObservedAtMs > t ||
    p.priorOperationId !== monitoringRuleOperationId(r, "start") ||
    r.finalPolicy.kind === "none"
  )
    return suspend("invalid-restore");
  if (o.data.monitored !== r.desiredMonitored)
    return suspend("conflicting-flag");
  const policy = r.finalPolicy;
  if (policy.kind === "at" && t < policy.atMs)
    return defer("not-due", policy.atMs);
  if (policy.kind === "duration" && t < p.startObservedAtMs + policy.durationMs)
    return defer("not-due", p.startObservedAtMs + policy.durationMs);
  if (policy.kind === "condition" && o.data.condition !== "satisfied")
    return defer(
      o.data.condition === "not-satisfied"
        ? "condition-pending"
        : "condition-unverified",
      t + policy.pollMs,
    );
  return {
    state: "ready" as const,
    phase: p.phase,
    operationId: monitoringRuleOperationId(r, p.phase),
    before: r.desiredMonitored,
    after: r.initialMonitored,
    searchRequested: false as const,
  };
}
/** Called only after a durable receipt and complete independent observation,
 * not on native acceptance. No automatic replay after a crash. */
export function nextMonitoringRulePhase(
  raw: unknown,
  observedAtMs: unknown,
  operationId: unknown,
) {
  const r = parseReviewedMonitoringRule(raw),
    t = ms.safeParse(observedAtMs);
  if (
    !r ||
    !t.success ||
    t.data < r.startAtMs ||
    operationId !== monitoringRuleOperationId(r, "start")
  )
    return null;
  const f = r.finalPolicy;
  if (f.kind === "none") return { state: "completed" as const };
  const next =
    f.kind === "at"
      ? Math.max(t.data, f.atMs)
      : f.kind === "duration"
        ? t.data + f.durationMs
        : t.data + f.pollMs;
  if (!ms.safeParse(next).success) return null;
  return {
    state: "waiting-restore" as const,
    phase: "restore" as const,
    nextCheckMs: next,
    startObservedAtMs: t.data,
    priorOperationId: operationId,
  };
}
