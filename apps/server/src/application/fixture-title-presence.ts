import { z } from "zod";
import {
  assessFixtureRegistration,
  fixtureCandidateIdentity,
  fixtureRegistrationState,
  projectFixtureRegistrationRows,
} from "./fixture-addition-registration.js";
import {
  fixtureTitlePagedResult,
  fixtureTitleSessionDetailInput,
} from "./fixture-title-search-sessions.js";

const sourceId = fixtureTitleSessionDetailInput.shape.source;
const maxTargets = 8;
export const fixtureTitlePresenceInput = fixtureTitleSessionDetailInput.extend({
  targets: z
    .array(sourceId)
    .min(1)
    .max(maxTargets)
    .refine(
      (ids) => new Set(ids).size === ids.length,
      "Request each target once",
    ),
});

const presenceState = z.discriminatedUnion("state", [
  fixtureRegistrationState.options[0].extend({
    fileObserved: z.boolean().nullable(),
  }),
  fixtureRegistrationState.options[1],
]);
const targetResult = z.strictObject({
  source: sourceId,
  presence: presenceState,
});
const identity = fixtureTitlePagedResult.options[0].pick({
  source: true,
  kind: true,
});

export const fixtureTitlePresenceResult = z.discriminatedUnion("state", [
  identity.extend({
    state: z.enum(["unavailable", "conflict", "changed", "expired"]),
  }),
  identity.extend({
    state: z.literal("compared"),
    mode: z.literal("fixture-only"),
    items: z.array(targetResult).max(maxTargets),
  }),
]);

type Presence = z.infer<typeof presenceState>;
const candidate = z.object({
  id: z.int().positive(),
  hasFile: z.boolean().optional(),
  statistics: z.object({ episodeFileCount: z.int().nonnegative() }).optional(),
});

export function projectFixtureTitlePresence(
  target: unknown,
  payload: unknown,
): Presence {
  const request = fixtureCandidateIdentity.safeParse(target);
  const unavailable = { state: "unavailable" } as const;
  if (!request.success) return unavailable;
  const { kind, source } = request.data;
  const rows = projectFixtureRegistrationRows(kind, payload);
  if (!rows) return unavailable;
  const registration = assessFixtureRegistration(request.data, {
    source,
    kind,
    rows,
  });
  if (!registration || registration.state !== "existing")
    return registration ?? unavailable;
  const index = rows.findIndex(
    ({ nativeId }) => nativeId === registration.nativeId,
  );
  const raw: unknown = Array.isArray(payload) ? payload[index] : undefined;
  const match = candidate.safeParse(raw);
  return {
    ...registration,
    fileObserved: !match.success
      ? null
      : kind === "radarr"
        ? (match.data.hasFile ?? null)
        : match.data.statistics === undefined
          ? null
          : match.data.statistics.episodeFileCount > 0,
  };
}
