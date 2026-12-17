import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { fixtureSourceReferencesSchema } from "./arr-default-references.js";
import {
  assessFixtureRegistration,
  fixtureCandidateIdentity,
  fixtureRegistrationState,
} from "./fixture-addition-registration.js";
import {
  createFixtureDestinationPreview,
  fixtureDestinationChoiceSchema,
  fixtureDestinationPreviewSchema,
} from "./fixture-destination-preview.js";
import {
  createPrivateArrDraftDestinationEvidence,
  createPrivateArrDraftTitleRevision,
} from "./private-arr-draft-inspection.js";

const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
const choice = fixtureDestinationChoiceSchema
  .pick({ profile: true, folder: true })
  .extend({ proof: token });
export const privateArrDestinationInput = z.discriminatedUnion("kind", [
  fixtureCandidateIdentity.options[0].extend({ choice: choice.optional() }),
  fixtureCandidateIdentity.options[1].extend({ choice: choice.optional() }),
]);
const base = z.strictObject({
  ...fixtureSourceReferencesSchema.pick({ source: true, kind: true }).shape,
  candidate: z.union(
    fixtureCandidateIdentity.options.map((x) => x.shape.candidate),
  ),
  mode: z.literal("read-only"),
});
export const privateArrDestinationOutput = z.discriminatedUnion("state", [
  base.extend({ state: z.enum(["selection-changed", "unavailable"]) }),
  base.extend({
    state: z.literal("blocked"),
    registration: fixtureRegistrationState,
  }),
  base.extend({
    state: z.literal("references"),
    proof: token,
    references: fixtureSourceReferencesSchema,
  }),
  base.extend({
    state: z.literal("preview"),
    registration: z.strictObject({ state: z.literal("not-observed") }),
    destination: fixtureDestinationPreviewSchema,
  }),
]);

type Read = ReturnType<typeof createPrivateArrDraftDestinationEvidence>;
type Revision = ReturnType<typeof createPrivateArrDraftTitleRevision>;

export function createApprovedPrivateArrDestinationPreview(
  options: Parameters<typeof createPrivateArrDraftTitleRevision>[0],
) {
  return createPrivateArrDestinationPreview(
    createPrivateArrDraftDestinationEvidence(options),
    createPrivateArrDraftTitleRevision(options),
  );
}

/** An explicit ID is not a title lookup. A missing local copy does not
 * verify that ID at the metadata provider or grant a future write. */
export function createPrivateArrDestinationPreview(
  observe: Read,
  currentRevision: Revision,
) {
  const localKey = randomBytes(32);
  return async (
    actor: string,
    scope: string,
    raw: unknown,
    permission: Parameters<Read>[2],
  ): Promise<z.infer<typeof privateArrDestinationOutput> | null> => {
    const input = privateArrDestinationInput.safeParse(raw);
    if (!input.success || !scope || permission.signal.aborted) return null;
    const { choice, ...target } = input.data;
    const { source, kind, candidate } = target;
    const output = { source, kind, candidate, mode: "read-only" } as const;
    const revision = () => currentRevision(actor, source, kind, permission);
    const start = await revision();
    if (start === null || permission.signal.aborted) return null;
    const proof = createHmac("sha256", localKey)
      .update(JSON.stringify([actor, scope, source, kind, candidate.id, start]))
      .digest("base64url");
    if (
      choice &&
      !timingSafeEqual(Buffer.from(proof), Buffer.from(choice.proof))
    )
      return { ...output, state: "selection-changed" };

    const current = await observe(actor, target, permission);
    const latest = await revision();
    if (latest === null || permission.signal.aborted) return null;
    if (
      latest !== start ||
      (current.state === "available" && current.value.revision !== start)
    )
      return { ...output, state: "selection-changed" };
    if (current.state !== "available")
      return current.state === "unavailable"
        ? { ...output, state: "unavailable" }
        : null;

    const registration = assessFixtureRegistration(
      target,
      current.value.registration,
    );
    if (registration?.state !== "not-observed")
      return {
        ...output,
        state: "blocked",
        registration: registration ?? { state: "unavailable" },
      };

    const references = fixtureSourceReferencesSchema.safeParse(
      current.value.references,
    );
    if (
      !references.success ||
      references.data.source !== source ||
      references.data.kind !== kind
    )
      return { ...output, state: "unavailable" };
    if (!choice)
      return {
        ...output,
        state: "references",
        proof,
        references: references.data,
      };
    const destination = await createFixtureDestinationPreview(
      async () => references.data,
    )(actor, { source, kind, profile: choice.profile, folder: choice.folder });
    return destination
      ? {
          ...output,
          state: "preview",
          destination,
          registration: { state: "not-observed" },
        }
      : { ...output, state: "unavailable" };
  };
}
