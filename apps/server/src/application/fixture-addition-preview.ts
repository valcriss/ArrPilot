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
    { service: "tvdb", id: 401, title: "Série fictive", year: 2024 },
    { service: "tvdb", id: 402, title: "Série fictive", year: 2026 },
  ],
  radarr: [
    { service: "tmdb", id: 401, title: "Film fictif", year: 2025 },
    { service: "tmdb", id: 402, title: "Film fictif", year: 2026 },
  ],
} as const;

export const fixtureAdditionChoiceSchema =
  fixtureDestinationChoiceSchema.extend({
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
    const { candidate: requested, ...destinationChoice } = choice.data;
    const { source, kind } = destinationChoice;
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
      return registration
        ? {
            candidate,
            registration,
            destination,
            mode: "preview-only" as const,
          }
        : null;
    } catch {
      return null;
    }
  };
}
