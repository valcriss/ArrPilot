import { z } from "zod";
import { isolatedReleaseLookup } from "./isolated-arr-release-projection.js";

const sourceId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const releaseGrabConfirmInput = z.strictObject({
  source: sourceId,
  target: isolatedReleaseLookup,
  sessionId: z.uuidv4(),
  preparationRef: z.uuidv4(),
  confirmed: z.literal(true),
});
