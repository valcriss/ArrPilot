import { z } from "zod";
import {
  isolatedReleaseLookup,
  isolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";
import {
  privateQualityProfileInput,
  privateQualityProfileOutput,
  matchesPrivateQualityProfile,
} from "./private-arr-quality-profile.js";
import { qualityDiagnosticSummary } from "./private-quality-diagnostic-rules.js";
export const privateQualityDiagnosticsInput = z.strictObject({
  source: privateQualityProfileInput.shape.source,
  target: isolatedReleaseLookup,
});
export const privateQualityDiagnosticsOutput = z.strictObject({
  source: privateQualityProfileInput.shape.source,
  target: isolatedReleaseTarget,
  profileId: z.int().positive().max(2147483647),
  observedAt: z.iso.datetime(),
  diagnosis: qualityDiagnosticSummary,
});
export function projectPrivateQualityDiagnostics(
  input: unknown,
  evidence: unknown,
) {
  const q = privateQualityDiagnosticsInput.safeParse(input),
    r = privateQualityProfileOutput.safeParse(evidence);
  if (
    !q.success ||
    !r.success ||
    r.data.state !== "observed" ||
    !r.data.assessment ||
    !r.data.diagnosis ||
    !matchesPrivateQualityProfile(r.data, q.data)
  )
    return null;
  const { assessment, observedAt, diagnosis } = r.data;
  const out = privateQualityDiagnosticsOutput.safeParse({
    source: assessment.source,
    target: assessment.target,
    profileId: assessment.profileId,
    observedAt,
    diagnosis,
  });
  return out.success ? out.data : null;
}
