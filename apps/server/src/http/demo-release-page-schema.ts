import { demoReleaseSessionPattern } from "@arrpilot/core";
import { demoSourceIdPattern } from "@arrpilot/core";
import { z } from "zod";
import {
  demoReleasePageDefault,
  demoReleasePageMaximum,
} from "../application/demo-release-pages.js";

export const demoReleasePageInput = z.strictObject({
  source: z.string().regex(demoSourceIdPattern),
  filmId: z.int().positive(),
  page: z.int().min(1).max(100).default(1),
  pageSize: z
    .int()
    .min(1)
    .max(demoReleasePageMaximum)
    .default(demoReleasePageDefault),
  sessionId: z.string().regex(demoReleaseSessionPattern).optional(),
});

export const demoFilmReviewInput = z.strictObject({
  source: z.string().regex(demoSourceIdPattern),
  filmId: z.int().positive(),
  sessionId: z.string().regex(demoReleaseSessionPattern),
  reviewRef: z.string().regex(demoReleaseSessionPattern),
});
