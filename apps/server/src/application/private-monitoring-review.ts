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
const privateSuspension = z.strictObject({
  state: z.literal("suspended"),
  reason: z.enum(["restored", "operator"]),
  dueAt: z.iso.datetime(),
  suspensionObservedAt: z.iso.datetime().nullable(),
  initialMonitored: z.boolean(),
  desiredMonitored: z.boolean(),
  source: z.enum(["enabled", "disabled"]),
  access: z.enum(["write-recorded", "read-only-recorded"]),
  externalState: z.literal("not-checked"),
});
const recordedPositions = z
  .array(
    z.strictObject({
      season: z.number().int().min(0).max(9999),
      episode: z.number().int().min(1).max(9999),
    }),
  )
  .min(1)
  .max(20)
  .refine(
    (positions) =>
      new Set(positions.map(({ season, episode }) => `${season}:${episode}`))
        .size === positions.length,
  );
const storedCondition = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({
    state: z.literal("recorded"),
    mode: z.enum(["files-present", "profile-cutoff"]),
    positions: recordedPositions,
  }),
]);

export const privateMonitoringReviewOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-visible") }),
  z.strictObject({ state: z.literal("unavailable") }),
  privateSuspension.extend({ condition: storedCondition.optional() }),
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

const pageAnchor = z.strictObject({
  dueMs: z.number().int().min(1).max(8_640_000_000_000_000),
  ruleId,
});
export const privateMonitoringListInput = z.strictObject({
  source: z
    .string()
    .regex(demoSourceIdPattern)
    .refine((value) => !/\s/u.test(value)),
  after: pageAnchor.optional(),
});
export const privateMonitoringListOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-visible") }),
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({
    state: z.literal("listed"),
    next: pageAnchor.nullable(),
    rules: z.array(privateSuspension.extend({ ruleId })).max(20),
  }),
]);
export type PrivateMonitoringListReader = (
  subjectId: string,
  source: string,
  after?: z.infer<typeof pageAnchor>,
) => Promise<z.infer<typeof privateMonitoringListOutput>>;

export function createPrivateMcpMonitoringList(
  bind: ReturnType<typeof createLocalMcpOAuthReadBinding>,
  read: PrivateMonitoringListReader,
) {
  return async (
    auth: AuthInfo,
    input: z.infer<typeof privateMonitoringListInput>,
  ) => {
    const grant = bind(auth);
    const notVisible = { state: "not-visible" } as const;
    try {
      if (!grant || !(await grant.readRestriction())?.has(input.source))
        return notVisible;
      const result = await read(grant.accountId, input.source, input.after);
      return (await grant.readRestriction())?.has(input.source)
        ? result
        : notVisible;
    } catch {
      return { state: "unavailable" } as const;
    }
  };
}
