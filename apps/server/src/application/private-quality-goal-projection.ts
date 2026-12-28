import { createHash } from "node:crypto";
import { z } from "zod";
import {
  isolatedReleaseTarget,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";
import {
  matchesPrivateQualityProfile,
  privateQualityProfileInput,
  privateQualityProfileOutput,
} from "./private-arr-quality-profile.js";
import { wantedTargetKey } from "./private-targeted-search-plan.js";

// First, bounded exact-selection contract for QUA-006. It is an internal
// projection, not a Web/MCP mutation, persisted goal or scheduler yet.
// A goal never licenses an Arr search, write, or physical-file assertion.
const source = privateQualityProfileInput.shape.source;
const target = z.strictObject({ source, target: isolatedReleaseTarget });
const criterion = z.enum([
  "declared-file",
  "configured-quality-cutoff",
  "configured-quality-and-format-target",
]);
const maxTargets = 25;
const maxObservationAgeMs = 30_000; // same fresh assessment boundary as scheduled-search review
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const targetKey = (entry: { source: string; target: IsolatedReleaseTarget }) =>
  JSON.stringify([entry.source, wantedTargetKey(entry.target)]);
const uniqueTargets = (
  entries: { source: string; target: IsolatedReleaseTarget }[],
) => new Set(entries.map(targetKey)).size === entries.length;
export const privateQualityGoalSelection = z.strictObject({
  criterion,
  targets: z.array(target).min(1).max(maxTargets).refine(uniqueTargets),
  dueOn: z.iso.date().nullable(),
});
const boundTarget = target.extend({ profileRevision: digest.nullable() });
const goal = z
  .strictObject({
    selection: privateQualityGoalSelection.omit({ targets: true }),
    targets: z.array(boundTarget).min(1).max(maxTargets).refine(uniqueTargets),
    createdAt: z.iso.datetime(),
  })
  .refine((value) =>
    value.targets.every(
      (entry) =>
        (value.selection.criterion === "declared-file") ===
        (entry.profileRevision === null),
    ),
  );
export type PrivateQualityGoalDefinition = z.infer<typeof goal>;
type Criterion = z.infer<typeof criterion>;
type Entry = z.infer<typeof target>;

function observed(entry: Entry, raw: unknown, now: number, notBefore = 0) {
  const parsed = privateQualityProfileOutput.safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.state !== "observed" ||
    !parsed.data.assessment ||
    !matchesPrivateQualityProfile(parsed.data, entry)
  )
    return null;
  const value = parsed.data;
  const at = Date.parse(value.observedAt);
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(at) ||
    at < notBefore ||
    at > now ||
    now - at > maxObservationAgeMs
  )
    return null;
  return value;
}
function revision(value: NonNullable<ReturnType<typeof observed>>) {
  // Reuse the conservative projected-profile digest convention used by
  // scheduled-search-review: any change in the normalized profile requires
  // a new explicit review. Never expose or accept this digest at the UI.
  return value.selected.state === "observed"
    ? createHash("sha256")
        .update(JSON.stringify(value.selected.profile))
        .digest("hex")
    : null;
}
function meaningfulProfile(
  value: NonNullable<ReturnType<typeof observed>>,
  kind: Criterion,
) {
  return (
    value.selected.state === "observed" &&
    value.selected.profile.cutoff.kind !== "unknown" &&
    value.selected.profile.cutoff.allowed &&
    (kind !== "configured-quality-and-format-target" ||
      value.selected.profile.cutoffFormatScore !== null)
  );
}

/** Bind a proposed goal to exact, freshly admitted target observations.
 * Callers must acquire the user's live source rights before and after each
 * observation, and preserve the binding at persistence. The array order is
 * the explicit selection order; a foreign or missing observation is refused.
 */
export function preparePrivateQualityGoal(
  input: unknown,
  evidence: readonly unknown[],
  now: number,
) {
  const q = privateQualityGoalSelection.safeParse(input);
  if (
    !q.success ||
    !Number.isFinite(now) ||
    evidence.length !== q.data.targets.length
  )
    return null;
  const targets = [];
  for (const [i, entry] of q.data.targets.entries()) {
    const value = observed(entry, evidence[i], now);
    if (!value) return null;
    if (q.data.criterion === "declared-file") {
      targets.push({ ...entry, profileRevision: null });
    } else {
      if (!meaningfulProfile(value, q.data.criterion)) return null;
      const profileRevision = revision(value);
      if (!profileRevision) return null;
      targets.push({ ...entry, profileRevision });
    }
  }
  const date = new Date(now);
  if (!Number.isFinite(date.getTime())) return null;
  const { targets: _, ...selection } = q.data;
  void _;
  const result = goal.safeParse({
    selection,
    targets,
    createdAt: date.toISOString(),
  });
  return result.success ? result.data : null;
}

type ItemState = "met" | "not-met" | "unknown" | "profile-changed";
function evaluateItem(
  entry: z.infer<typeof boundTarget>,
  kind: Criterion,
  evidence: unknown,
  now: number,
  createdAt: number,
): ItemState {
  const value = observed(entry, evidence, now, createdAt);
  if (!value?.assessment) return "unknown";
  const { assessment } = value;
  if (kind !== "declared-file") {
    const current = revision(value);
    if (!current) return "unknown";
    if (current !== entry.profileRevision) return "profile-changed";
    if (!meaningfulProfile(value, kind)) return "unknown";
  }
  if (assessment.file.state === "none") return "not-met";
  if (assessment.file.state !== "observed") return "unknown";
  if (kind === "declared-file") return "met";
  const { axes } = assessment;
  // Configured cutoff and allowance are independent, especially when Arr
  // upgrades are disabled. The effective floor is NOT the personal target.
  const checks = [
    axes.qualityAllowed === "allowed"
      ? "met"
      : axes.qualityAllowed === "not-allowed"
        ? "below"
        : "unknown",
    axes.configuredQualityCutoff,
  ];
  if (value.selected.state !== "observed") return "unknown";
  // An absent minimum score is unknown, not proof of profile compliance.
  checks.push(axes.minimumFormatScore);
  if (kind === "configured-quality-and-format-target")
    checks.push(axes.configuredFormatTarget);
  return checks.includes("below")
    ? "not-met"
    : checks.includes("unknown")
      ? "unknown"
      : "met";
}

/** Evaluate only new exact observations. Unknown/changed are counted in the
 * explicit denominator, never silently excluded or described as success.
 * The result contains no raw profile, digest, identifier or action ticket.
 * All native/network and durable-state effects live outside this helper.
 */
export function projectPrivateQualityGoalProgress(
  rawGoal: unknown,
  evidence: readonly unknown[],
  now: number,
) {
  const parsed = goal.safeParse(rawGoal);
  if (
    !parsed.success ||
    !Number.isFinite(now) ||
    evidence.length !== parsed.data.targets.length
  )
    return null;
  const { selection, targets, createdAt } = parsed.data;
  const start = Date.parse(createdAt);
  if (now < start) return null;
  const counts = { met: 0, "not-met": 0, unknown: 0, "profile-changed": 0 };
  for (const [i, entry] of targets.entries())
    counts[evaluateItem(entry, selection.criterion, evidence[i], now, start)]++;
  const state =
    counts["profile-changed"] > 0
      ? "review-required"
      : counts.met === targets.length
        ? "met"
        : counts["not-met"] > 0
          ? "not-met"
          : "indeterminate";
  return {
    state,
    criterion: selection.criterion,
    total: targets.length,
    met: counts.met,
    notMet: counts["not-met"],
    unknown: counts.unknown,
    profileChanged: counts["profile-changed"],
    dueOn: selection.dueOn,
    basis: "exact-selected-targets-native-declarations" as const,
    diskEvidence: "not-checked" as const,
    actionability: "not-established" as const,
  };
}
