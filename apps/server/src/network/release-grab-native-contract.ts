import { z } from "zod";
export const nativeReleaseGrabPayload = z.strictObject({
  guid: z
    .string()
    .min(1)
    .max(8192)
    .refine(
      (v) =>
        v.trim() === v &&
        !Array.from(v).some((ch) => {
          const c = ch.charCodeAt(0);
          return c < 32 || c === 127;
        }),
    ),
  indexerId: z.int().positive().max(2147483647),
});
export type NativeReleaseGrabPayload = z.infer<typeof nativeReleaseGrabPayload>;
