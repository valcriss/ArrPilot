import { createHash } from "node:crypto";
import { z } from "zod";
import {
  compareDeclaredQuality,
  privateQualityProfileOutput,
} from "./private-arr-quality-profile.js";
import type {
  CurrentFilePointer,
  PrivateCurrentFile,
} from "./private-arr-current-file.js";

/** Only the explicitly configured native quality axis (ordered quality/group,
 * allowed flags and cutoff ID). Effective floor when upgrades are disabled,
 * resolution, custom-format scores and a wanted-page omission are not
 * substitutes for this requested condition. The entire observed selected
 * profile is bound to the review, including its non-quality axes. */
export function bindRuleCutoffProfile(
  value: unknown,
  kind: "radarr" | "sonarr",
  profileId: number,
) {
  const parsed = privateQualityProfileOutput.safeParse(value);
  if (
    !parsed.success ||
    parsed.data.state !== "observed" ||
    parsed.data.kind !== kind ||
    parsed.data.selected.state !== "observed" ||
    parsed.data.selected.profile.id !== profileId
  )
    return null;
  const profile = parsed.data.selected.profile;
  const resolved = profile.cutoff.kind !== "unknown" && profile.cutoff.allowed;
  return {
    profile,
    profileRevision: createHash("sha256")
      .update(
        JSON.stringify(["monitoring-configured-cutoff-v1", kind, profile]),
      )
      .digest("hex"),
    resolved,
  };
}
export type RuleCutoffProfile = NonNullable<
  ReturnType<typeof bindRuleCutoffProfile>
>;
export type RuleCutoffState = "met" | "not-met" | "unknown";

export function classifyRuleCutoff(
  binding: RuleCutoffProfile,
  pointer: CurrentFilePointer,
  file: PrivateCurrentFile | null,
): RuleCutoffState {
  // A genuinely absent declared file cannot meet a valid cutoff. Missing
  // metadata, a shared file, an unresolved or disallowed cutoff are unknown.
  if (!binding.resolved) return "unknown";
  if (pointer.state === "none") return file === null ? "not-met" : "unknown";
  if (pointer.state !== "present" || !file || file.fileId !== pointer.fileId)
    return "unknown";
  const axes = compareDeclaredQuality(binding.profile, file);
  if (axes.qualityAllowed === "not-allowed") return "not-met";
  if (axes.qualityAllowed !== "allowed") return "unknown";
  return axes.configuredQualityCutoff === "met"
    ? "met"
    : axes.configuredQualityCutoff === "below"
      ? "not-met"
      : "unknown";
}

/** Display before acceptance, not a configurable command, and never a
 * statement about custom-format scores or the physical filesystem. */
export const ruleCutoffTargetSummary = z.strictObject({
  profileId: z.int().positive(),
  cutoffId: z.int().min(0),
  cutoffResolved: z.literal(true),
  basis: z.literal("configured-quality-order"),
  state: z.enum(["satisfied", "not-satisfied", "unknown"]),
  customFormatsEvaluated: z.literal(false),
  diskEvidence: z.literal("not-checked"),
});
export type RuleCutoffTargetSummary = z.infer<typeof ruleCutoffTargetSummary>;
