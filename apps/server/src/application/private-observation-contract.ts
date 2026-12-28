import { z } from "zod";

/** A bounded prior source observation, not evidence that the source is unchanged. */
export const privateObservationEvidence = z.strictObject({
  observedAt: z.iso.datetime(),
  reuse: z.literal(["fresh", "cached", "coalesced"]),
  warning: z.literal("not-current-state-proof"),
});
