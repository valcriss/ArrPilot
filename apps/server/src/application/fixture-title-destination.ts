import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  fixtureSourceReferencesSchema,
  type FixtureSourceReferences,
} from "./arr-default-references.js";
import {
  assessFixtureRegistration,
  fixtureRegistrationEvidence,
  fixtureRegistrationState,
} from "./fixture-addition-registration.js";
import {
  createFixtureDestinationPreview,
  fixtureDestinationChoiceSchema,
  fixtureDestinationPreviewSchema,
} from "./fixture-destination-preview.js";
import {
  assessFixtureAdditionIntent,
  fixtureAdditionIntentChoice,
  fixtureAdditionIntentResult,
} from "./fixture-addition-intent.js";
import {
  fixtureTitleSessionDetailInput,
  fixtureTitleSessionPreviewInput,
} from "./fixture-title-search-sessions.js";

const identity = fixtureTitleSessionDetailInput.pick({
  source: true,
  kind: true,
});
const proof = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
const target = identity.shape.source;
const choiceSchema = fixtureDestinationChoiceSchema
  .pick({ profile: true, folder: true })
  .extend({ proof });

export const fixtureTitleDestinationInput = fixtureTitleSessionDetailInput
  .extend({
    target,
    choice: choiceSchema.optional(),
    intent: fixtureAdditionIntentChoice.optional(),
    prepareBatch: z.literal(true).optional(),
  })
  .refine(({ target, source }) => target !== source, "Choose another source")
  .refine(
    ({ intent, kind }) => intent === undefined || intent.kind === kind,
    "Use an intent for the selected service",
  )
  .refine(
    ({ prepareBatch, choice, intent }) =>
      !prepareBatch ||
      (choice !== undefined &&
        intent?.kind === "sonarr" &&
        intent.seasons?.mode === "exact"),
    "Choose the destination references and exact series seasons",
  );

const bound = identity.extend({ target, mode: z.literal("preview-only") });
export const fixtureTitleDestinationResult = z.discriminatedUnion("state", [
  identity.extend({
    state: z.enum([
      "expired",
      "changed",
      "conflict",
      "unavailable",
      "target-changed",
    ]),
  }),
  bound.extend({
    state: z.literal("blocked"),
    registration: fixtureRegistrationState,
  }),
  bound.extend({
    state: z.literal("references"),
    proof,
    references: fixtureSourceReferencesSchema,
  }),
  bound.extend({
    state: z.literal("batch-choice"),
    selection: fixtureTitleSessionPreviewInput,
  }),
  bound.extend({
    state: z.literal("preview"),
    destination: fixtureDestinationPreviewSchema,
    intent: fixtureAdditionIntentResult.optional(),
  }),
]);

type Input = z.infer<typeof fixtureTitleDestinationInput>;
type Output = z.infer<typeof fixtureTitleDestinationResult>;
type Evidence = {
  revision: string;
  references: FixtureSourceReferences | null;
  registration: z.infer<typeof fixtureRegistrationEvidence> | null;
};

/** The current Web/MCP session validates the anchor separately. This logic
 * binds the observed destination to the same selection and consent, then
 * verifies the catalogue and both reference labels again on preview. */
export function createFixtureTitleDestination() {
  const localKey = randomBytes(32);
  return async (
    scope: string,
    data: Input,
    currentRevision: () => Promise<string | null>,
    observe: () => Promise<Evidence | null>,
  ): Promise<Output | null> => {
    const { source, kind, target, selected, choice, searchId, intent } = data;
    const origin = { source, kind };
    if (
      source === target ||
      (intent !== undefined && intent.kind !== kind) ||
      selected.service !== (kind === "sonarr" ? "tvdb" : "tmdb")
    )
      return null;
    const revision = await currentRevision();
    if (revision === null) return null;
    const seal = createHmac("sha256", localKey)
      .update(
        JSON.stringify([
          scope,
          searchId,
          source,
          kind,
          selected.id,
          target,
          revision,
          intent ?? null,
        ]),
      )
      .digest("base64url");
    if (
      choice &&
      (!proof.safeParse(choice.proof).success ||
        !timingSafeEqual(Buffer.from(choice.proof), Buffer.from(seal)))
    )
      return { ...origin, state: "target-changed" };

    const evidence = await observe();
    const latest = await currentRevision();
    if (latest === null) return null;
    if (revision !== latest || (evidence && evidence.revision !== revision))
      return { ...origin, state: "target-changed" };
    if (!evidence) return { ...origin, state: "unavailable" };
    const mode = { ...origin, target, mode: "preview-only" } as const;
    const registration =
      evidence.registration &&
      assessFixtureRegistration(
        {
          source: target,
          kind,
          candidate: { service: selected.service, id: selected.id },
        },
        evidence.registration,
      );
    if (registration?.state !== "not-observed")
      return {
        ...mode,
        state: "blocked",
        registration: registration ?? { state: "unavailable" },
      };

    const references = fixtureSourceReferencesSchema.safeParse(
      evidence.references,
    );
    if (
      !references.success ||
      references.data.source !== target ||
      references.data.kind !== kind
    )
      return { ...origin, state: "unavailable" };
    if (!choice)
      return {
        ...mode,
        state: "references",
        proof: seal,
        references: references.data,
      };
    const preview = await createFixtureDestinationPreview(
      async () => references.data,
    )(scope, {
      source: target,
      kind,
      profile: choice.profile,
      folder: choice.folder,
    });
    if (preview === null) return { ...origin, state: "unavailable" };
    const scopePreview =
      intent === undefined
        ? null
        : preview.state !== "confirmed"
          ? { kind, state: "destination-unconfirmed" as const }
          : assessFixtureAdditionIntent(
              intent,
              selected.seasons === null
                ? { observation: "unavailable", seasons: null }
                : { observation: "observed", seasons: selected.seasons },
            );
    return {
      ...mode,
      state: "preview",
      destination: preview,
      ...(scopePreview ? { intent: scopePreview } : {}),
    };
  };
}
