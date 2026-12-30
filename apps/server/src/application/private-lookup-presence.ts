import { z } from "zod";

// A fresh observation of one explicitly selected cached candidate on one source.
// This does not establish filesystem, download, or global library evidence.
const id = z.int().positive().max(2147483647);
const quality = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine(
    (v) =>
      !/[\p{C}<>\\/]/u.test(v) &&
      !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(v),
  );
const base = { candidateId: id };
const observed = {
  ...base,
  observedAtMs: z.int().positive().max(8640000000000000),
};
export const lookupPresence = z.discriminatedUnion("state", [
  z.strictObject({ ...base, state: z.literal("unavailable") }),
  z.strictObject({ ...observed, state: z.literal("not-observed") }),
  z
    .strictObject({
      ...observed,
      state: z.literal("registered"),
      nativeId: id,
      profileId: id.nullable(),
      monitored: z.boolean().nullable(),
      fileState: z.enum(["reported", "none", "unknown"]),
      quality: quality.nullable(),
    })
    .refine((v) => v.fileState === "reported" || v.quality === null),
]);
export type LookupPresence = z.infer<typeof lookupPresence>;
