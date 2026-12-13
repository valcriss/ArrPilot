import { z } from "zod";
import type { projectFixtureMovieCollection } from "./fixture-movie-collection.js";
import type { FixtureSourceReferences } from "./arr-default-references.js";
import {
  assessFixtureAdditionIntent,
  fixtureAdditionIntentChoice,
  fixtureAdditionIntentResult,
} from "./fixture-addition-intent.js";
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
  fixtureDiscoveredTitle,
  fixtureTitleDetails,
  projectFixtureTitleDetail,
  fixtureTitleQuery,
  projectFixtureTitleSearch,
  projectFixtureTitleCandidates,
  revalidateFixtureTitle,
} from "./fixture-title-discovery.js";

export const fixtureTitleSearchInput = fixtureTitleQuery.extend({
  source: fixtureDestinationChoiceSchema.shape.source,
});
export const fixtureTitlePreviewInput = fixtureDestinationChoiceSchema.extend({
  query: fixtureTitleQuery.omit({ kind: true }),
  selected: fixtureDiscoveredTitle,
  intent: fixtureAdditionIntentChoice.optional(),
});

const sourceIdentity = fixtureTitleSearchInput.pick({
  source: true,
  kind: true,
});
export const fixtureTitleDetailInput = sourceIdentity.extend({
  query: fixtureTitleQuery.omit({ kind: true }),
  selected: fixtureDiscoveredTitle,
});
export const fixtureTitleDetailResult = z.discriminatedUnion("state", [
  sourceIdentity.extend({
    state: z.enum(["unavailable", "conflict", "changed", "expired"]),
  }),
  sourceIdentity.extend({
    state: z.literal("selected"),
    candidate: fixtureDiscoveredTitle,
    details: fixtureTitleDetails,
    mode: z.literal("fixture-only"),
  }),
]);
export const fixtureTitleSearchResult = z.discriminatedUnion("state", [
  sourceIdentity.extend({ state: z.literal("unavailable") }),
  sourceIdentity.extend({
    state: z.literal("observed"),
    candidates: z.array(fixtureDiscoveredTitle).max(20),
    conflicting: z.int().min(0).max(128),
    truncated: z.boolean(),
  }),
]);
export const fixtureTitleSelectedReport = sourceIdentity.extend({
  state: z.literal("selected"),
  candidate: fixtureDiscoveredTitle,
  destination: fixtureDestinationPreviewSchema,
  registration: fixtureRegistrationState,
  intent: fixtureAdditionIntentResult.optional(),
  mode: z.literal("preview-only"),
});
export const fixtureTitlePreviewResult = z.discriminatedUnion("state", [
  sourceIdentity.extend({
    state: z.enum(["unavailable", "conflict", "changed", "expired"]),
  }),
  fixtureTitleSelectedReport,
]);

type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
type Observation =
  | { state: "hidden" | "unavailable" }
  | {
      state: "available";
      lookup: unknown;
      references: FixtureSourceReferences | null;
      registration: z.infer<typeof fixtureRegistrationEvidence> | null;
    };
type ReadFixture = (
  actor: string,
  request: z.infer<typeof fixtureTitleSearchInput>,
  permission: Permission,
  forPreview: boolean,
) => Promise<Observation>;

/** Only compose evidence supplied by an explicitly injected disposable recipe.
 * No URL, token, provider route or write operation is accepted here. */
export function createFixtureTitleDiscoveryPreview(read: ReadFixture) {
  async function observe(
    actor: string,
    request: z.infer<typeof fixtureTitleSearchInput>,
    permission: Permission,
    preview: boolean,
  ): Promise<Observation> {
    const allowed = async () =>
      !permission.signal.aborted &&
      (await permission.stillSignedIn().catch(() => false)) &&
      !permission.signal.aborted;
    if (!(await allowed())) return { state: "hidden" };
    const value = await read(actor, request, permission, preview).catch(
      (): Observation => ({ state: "unavailable" }),
    );
    return (await allowed()) ? value : { state: "hidden" };
  }

  return {
    async search(actor: string, raw: unknown, permission: Permission) {
      const parsed = fixtureTitleSearchInput.safeParse(raw);
      if (!parsed.success) return null;
      const { source, ...query } = parsed.data;
      if (projectFixtureTitleSearch(query, []) === null) return null;
      const current = await observe(actor, parsed.data, permission, false);
      if (current.state === "hidden") return null;
      const result = projectFixtureTitleSearch(
        query,
        current.state === "available" ? current.lookup : null,
      );
      return result && { source, kind: query.kind, ...result };
    },

    async all(actor: string, raw: unknown, permission: Permission) {
      const parsed = fixtureTitleSearchInput.safeParse(raw);
      if (!parsed.success) return null;
      const { title, kind, year } = parsed.data;
      const query = { title, kind, year };
      if (projectFixtureTitleCandidates(query, []) === null) return null;
      const current = await observe(actor, parsed.data, permission, false);
      if (current.state === "hidden") return null;
      return projectFixtureTitleCandidates(
        query,
        current.state === "available" ? current.lookup : null,
      );
    },
    async detail(actor: string, raw: unknown, permission: Permission) {
      const parsed = fixtureTitleDetailInput.safeParse(raw);
      if (!parsed.success) return null;
      const { source, kind, query, selected } = parsed.data;
      const identity = { source, kind };
      const request = { ...query, kind };
      if (revalidateFixtureTitle(request, selected, []) === null) return null;
      const current = await observe(
        actor,
        { source, ...request },
        permission,
        false,
      );
      if (current.state === "hidden") return null;
      const result = projectFixtureTitleDetail(
        request,
        selected,
        current.state === "available" ? current.lookup : null,
      );
      return (
        result &&
        (result.state === "selected"
          ? { ...identity, ...result, mode: "fixture-only" as const }
          : { ...identity, ...result })
      );
    },
    async movieCollection(
      actor: string,
      raw: unknown,
      permission: Permission,
      project: typeof projectFixtureMovieCollection,
    ) {
      const parsed = fixtureTitleDetailInput.safeParse(raw);
      if (!parsed.success || parsed.data.kind !== "radarr") return null;
      const { source, query, selected } = parsed.data;
      const request = { ...query, kind: "radarr" as const };
      const current = await observe(
        actor,
        { source, ...request },
        permission,
        false,
      );
      if (current.state === "hidden") return null;
      const lookup = current.state === "available" ? current.lookup : null;
      const selectedFilm = revalidateFixtureTitle(
        request,
        selected,
        lookup,
        true,
      );
      if (selectedFilm?.state !== "selected") return selectedFilm;
      return project(selectedFilm.candidate.id, lookup);
    },
    async preview(
      actor: string,
      raw: unknown,
      permission: Permission,
      allPages = false,
    ) {
      const parsed = fixtureTitlePreviewInput.safeParse(raw);
      if (!parsed.success) return null;
      const { query, selected, intent, ...destinationChoice } = parsed.data;
      const { source, kind } = destinationChoice;
      const identity = { source, kind };
      const request = { ...query, kind };
      if (
        (intent && intent.kind !== kind) ||
        revalidateFixtureTitle(request, selected, []) === null
      )
        return null;
      const current = await observe(
        actor,
        { source, ...request },
        permission,
        true,
      );
      if (current.state === "hidden") return null;
      if (current.state !== "available")
        return { ...identity, state: "unavailable" as const };
      const selection = revalidateFixtureTitle(
        request,
        selected,
        current.lookup,
        allPages,
      );
      if (selection === null) return null;
      if (selection.state !== "selected") return { ...identity, ...selection };
      const { candidate } = selection;
      const destination = current.references
        ? await createFixtureDestinationPreview(async () => current.references)(
            actor,
            destinationChoice,
          )
        : null;
      if (destination === null)
        return { ...identity, state: "unavailable" as const };
      const registration = current.registration
        ? assessFixtureRegistration(
            {
              ...identity,
              candidate: { service: candidate.service, id: candidate.id },
            },
            current.registration,
          )
        : { state: "unavailable" as const };
      if (registration === null)
        return { ...identity, state: "unavailable" as const };
      const scope =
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
                    candidate.seasons === null
                      ? { observation: "unavailable", seasons: null }
                      : { observation: "observed", seasons: candidate.seasons },
                  );
      return {
        ...identity,
        state: "selected" as const,
        candidate,
        registration,
        destination,
        ...(scope ? { intent: scope } : {}),
        mode: "preview-only" as const,
      };
    },
  };
}
