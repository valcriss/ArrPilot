import { demoSourceIdPattern } from "@arrpilot/core";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { createLocalMcpOAuthReadBinding } from "./local-mcp-oauth-account-library.js";

const ruleId = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u)
  .max(128)
  .refine((value) => !/\s/u.test(value));
export const privateMonitoringReviewInput = z.strictObject({ ruleId });
export const privateMcpMonitoringReviewInput =
  privateMonitoringReviewInput.extend({
    source: z.string().regex(demoSourceIdPattern),
  });
export const privateMonitoringReviewOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-visible") }),
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({
    state: z.literal("suspended"),
    reason: z.enum(["restored", "operator"]),
    dueAt: z.iso.datetime(),
    suspensionObservedAt: z.iso.datetime().nullable(),
    initialMonitored: z.boolean(),
    desiredMonitored: z.boolean(),
    source: z.enum(["enabled", "disabled"]),
    access: z.enum(["write-recorded", "read-only-recorded"]),
    externalState: z.literal("not-checked"),
  }),
]);

export type PrivateMonitoringReviewReader = (
  subjectId: string,
  ruleId: string,
  source?: string,
) => Promise<z.infer<typeof privateMonitoringReviewOutput>>;

export function createPrivateMcpMonitoringReview(
  bind: ReturnType<typeof createLocalMcpOAuthReadBinding>,
  read: PrivateMonitoringReviewReader,
) {
  return async (
    auth: AuthInfo,
    input: z.infer<typeof privateMcpMonitoringReviewInput>,
  ) => {
    const grant = bind(auth);
    const notVisible = { state: "not-visible" } as const;
    try {
      if (!(await grant?.readRestriction())?.has(input.source) || !grant)
        return notVisible;
      const result = await read(grant.accountId, input.ruleId, input.source);
      return (await grant.readRestriction())?.has(input.source)
        ? result
        : notVisible;
    } catch {
      return { state: "unavailable" } as const;
    }
  };
}
