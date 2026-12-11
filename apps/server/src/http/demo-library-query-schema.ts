import { z } from "zod/v4";
import { demoLibraryCursorPattern, demoSourceIdPattern } from "@arrpilot/core";

export const demoLibraryQuerySchema = z.strictObject({
  kind: z.enum(["sonarr", "radarr"]),
  source: z.string().regex(demoSourceIdPattern).optional(),
  title: z.string().max(160).optional(),
  year: z.int().min(1000).max(9999).optional(),
  after: z.string().regex(demoLibraryCursorPattern).optional(),
  limit: z.int().min(1).max(100).optional(),
});
