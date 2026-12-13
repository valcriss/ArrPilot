import {
  assessFixtureAdditionIntent,
  fixtureAdditionIntentChoice,
  fixtureAdditionIntentResult,
} from "./fixture-addition-intent.js";
import { z } from "zod";
import type { FixtureSourceReferences } from "./arr-default-references.js";
import {
  createFixtureDestinationPreview,
  fixtureDestinationChoiceSchema,
  fixtureDestinationPreviewSchema,
} from "./fixture-destination-preview.js";
import {
  assessFixtureRegistration,
  fixtureCandidateIdentity,
  fixtureRegistrationEvidence,
  fixtureRegistrationState,
} from "./fixture-addition-registration.js";

export const fixtureAdditionCandidates = {
  sonarr: [
    {
      service: "tvdb",
      id: 401,
      title: "Série fictive",
      year: 2024,
      testSeasons: [1, 2],
    },
    {
      service: "tvdb",
      id: 402,
      title: "Série fictive",
      year: 2026,
      testSeasons: [0, 1, 3, 5],
    },
  ],
  radarr: [
    { service: "tmdb", id: 401, title: "Film fictif", year: 2025 },
    { service: "tmdb", id: 402, title: "Film fictif", year: 2026 },
  ],
} as const;

export const fixtureAdditionChoiceSchema =
  fixtureDestinationChoiceSchema.extend({
    intent: fixtureAdditionIntentChoice.optional(),
    candidate: z.strictObject({
      service: z.enum(["tvdb", "tmdb"]),
      id: z.number().int().positive().max(2_147_483_647),
    }),
  });
export const fixtureAdditionPreviewSchema = z.strictObject({
  candidate: fixtureAdditionChoiceSchema.shape.candidate.extend({
    title: z.string().min(1).max(100),
    year: z.number().int(),
  }),
  destination: fixtureDestinationPreviewSchema,
  registration: fixtureRegistrationState,
  intent: fixtureAdditionIntentResult.optional(),
  mode: z.literal("preview-only"),
});

export function createFixtureAdditionPreview(
  read: (
    subject: string,
    source: string,
  ) => Promise<{
    references: FixtureSourceReferences;
    registration: z.infer<typeof fixtureRegistrationEvidence> | null;
  } | null>,
) {
  return async (subject: string, input: unknown) => {
    const choice = fixtureAdditionChoiceSchema.safeParse(input);
    if (!choice.success) return null;
    const { candidate: requested, intent, ...destinationChoice } = choice.data;
    const { source, kind } = destinationChoice;
    if (intent && intent.kind !== kind) return null;
    const identity = { source, kind, candidate: requested };
    if (!fixtureCandidateIdentity.safeParse(identity).success) return null;
    const candidate = fixtureAdditionCandidates[kind].find(
      ({ service, id }) => service === requested.service && id === requested.id,
    );
    if (!candidate) return null;
    try {
      const current = await read(subject, source);
      if (!current) return null;
      const destination = await createFixtureDestinationPreview(
        async () => current.references,
      )(subject, destinationChoice);
      if (!destination) return null;
      const registration =
        current.registration === null
          ? { state: "unavailable" as const }
          : assessFixtureRegistration(identity, current.registration);
      if (!registration) return null;
      const projection =
        intent === undefined
          ? undefined
          : registration.state === "existing"
            ? { kind, state: "existing-unchanged" as const }
            : registration.state !== "not-observed"
              ? { kind, state: "registration-unconfirmed" as const }
              : destination.state !== "confirmed"
                ? { kind, state: "destination-unconfirmed" as const }
                : assessFixtureAdditionIntent(
                    intent,
                    "testSeasons" in candidate
                      ? {
                          observation: "observed",
                          seasons: [...candidate.testSeasons],
                        }
                      : { observation: "unavailable", seasons: null },
                  );
      return {
        candidate: {
          service: candidate.service,
          id: candidate.id,
          title: candidate.title,
          year: candidate.year,
        },
        registration,
        destination,
        ...(projection ? { intent: projection } : {}),
        mode: "preview-only" as const,
      };
    } catch {
      return null;
    }
  };
}
