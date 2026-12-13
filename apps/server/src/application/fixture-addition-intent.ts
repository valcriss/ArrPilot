import {
  demoMovieIntents,
  demoSeasonScopeStates,
  describeDemoMovieIntent,
  maxDemoSeasonChoice,
  previewDemoSeasonScope,
  type DemoSeriesSeasons,
} from "@arrpilot/core";
import { z } from "zod";

const mode = z.enum(demoMovieIntents);
const seasonChoice = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("all"), includeSpecials: z.boolean() }),
  z.strictObject({
    mode: z.literal("latest"),
    count: z.number().int().min(1).max(maxDemoSeasonChoice),
    includeSpecials: z.boolean(),
  }),
  z.strictObject({
    mode: z.literal("exact"),
    numbers: z
      .array(z.number().int().min(0).max(9999))
      .min(1)
      .max(maxDemoSeasonChoice),
  }),
]);

export const fixtureAdditionIntentChoice = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("radarr"), mode }),
  z.strictObject({
    kind: z.literal("sonarr"),
    mode,
    seasons: seasonChoice.nullable(),
    futureSeasons: z.boolean(),
  }),
]);

const described = z.strictObject({
  intent: z.strictObject({
    mode,
    monitored: z.boolean(),
    initialSearch: z.boolean(),
  }),
});
export const fixtureAdditionIntentResult = z.union([
  described.extend({
    kind: z.literal("radarr"),
    state: z.literal("described"),
  }),
  described.extend({
    kind: z.literal("sonarr"),
    state: z.literal("described"),
    numbers: z.array(z.number().int().min(0).max(9999)).max(128),
    futureSeasons: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("sonarr"),
    state: z.enum(["incompatible", "scope-required"]),
  }),
  z.strictObject({
    kind: z.literal("sonarr"),
    state: z.literal("scope-unresolved"),
    reason: z.enum(demoSeasonScopeStates),
  }),
  z.strictObject({
    kind: z.enum(["sonarr", "radarr"]),
    state: z.enum([
      "existing-unchanged",
      "registration-unconfirmed",
      "destination-unconfirmed",
    ]),
  }),
]);

/** This interpreter describes a request in the fixture, never an action.
 * A future season is intent only; it is not included in observed numbers. */
export function assessFixtureAdditionIntent(
  input: unknown,
  sourceSeasons: DemoSeriesSeasons,
): z.infer<typeof fixtureAdditionIntentResult> | null {
  const request = fixtureAdditionIntentChoice.safeParse(input);
  if (!request.success) return null;
  const intent = describeDemoMovieIntent(request.data.mode);
  if (intent === null) return null;
  if (request.data.kind === "radarr")
    return { kind: "radarr", state: "described", intent } as const;

  const { seasons, futureSeasons } = request.data;
  if (!intent.monitored)
    return seasons !== null || futureSeasons
      ? ({ kind: "sonarr", state: "incompatible" } as const)
      : ({
          kind: "sonarr",
          state: "described",
          intent,
          numbers: [],
          futureSeasons,
        } as const);
  if (seasons === null) {
    if (!futureSeasons || intent.initialSearch)
      return { kind: "sonarr", state: "scope-required" } as const;
    return {
      kind: "sonarr",
      state: "described",
      intent,
      numbers: [],
      futureSeasons,
    } as const;
  }
  const scope = previewDemoSeasonScope(sourceSeasons, seasons);
  if (scope.state !== "resolved" || scope.numbers === null)
    return {
      kind: "sonarr",
      state: "scope-unresolved",
      reason: scope.state,
    } as const;
  return {
    kind: "sonarr",
    state: "described",
    intent,
    numbers: scope.numbers,
    futureSeasons,
  } as const;
}
