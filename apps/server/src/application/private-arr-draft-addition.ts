import { createFixtureTitleDiscoveryPreview } from "./fixture-title-discovery-preview.js";
import { createPrivateCatalogueSelection } from "./private-arr-catalogue-selection.js";
import { createPrivateAdditionSimulation } from "./private-arr-draft-simulation.js";
import { fixtureSourceReferencesSchema } from "./arr-default-references.js";
import {
  createFixtureAdditionPreview,
  fixtureAdditionChoiceSchema,
} from "./fixture-addition-preview.js";
import {
  createFixtureDestinationPreview,
  fixtureDestinationChoiceSchema,
} from "./fixture-destination-preview.js";
import {
  createPrivateArrDraftCatalogueEvidence,
  createPrivateArrDraftAdditionEvidence,
  createPrivateArrDraftTitleDiscoveryEvidence,
  type DisposableTitleLookup,
} from "./private-arr-draft-inspection.js";

export const privateAdditionReferenceQuery = fixtureSourceReferencesSchema.pick(
  {
    source: true,
    kind: true,
  },
);

/** Web and MCP share one captured observation per preview. Neither the
 * selected references nor the pre-existing media come from the caller.
 */
export function createPrivateArrDraftAddition(
  options: Parameters<typeof createPrivateArrDraftAdditionEvidence>[0],
  fixtureLookup?: DisposableTitleLookup,
) {
  const discovery =
    fixtureLookup === undefined
      ? undefined
      : createFixtureTitleDiscoveryPreview(
          createPrivateArrDraftTitleDiscoveryEvidence(options, fixtureLookup),
        );
  const simulateAddition = createPrivateAdditionSimulation();
  const library = createPrivateCatalogueSelection(
    createPrivateArrDraftCatalogueEvidence(options),
  );
  const observe = createPrivateArrDraftAdditionEvidence(options);
  type Permission = Parameters<typeof observe>[3];
  async function references(
    actor: string,
    raw: unknown,
    permission: Permission,
  ) {
    const query = privateAdditionReferenceQuery.safeParse(raw);
    if (!query.success) return null;
    const { source, kind } = query.data;
    const evidence = await observe(actor, source, kind, permission);
    return evidence.state === "available" ? evidence.value.references : null;
  }
  async function destination(
    actor: string,
    raw: unknown,
    permission: Permission,
  ) {
    const choice = fixtureDestinationChoiceSchema.safeParse(raw);
    if (!choice.success) return null;
    const { source, kind } = choice.data;
    return createFixtureDestinationPreview(() =>
      references(actor, { source, kind }, permission),
    )(actor, choice.data);
  }
  async function addition(actor: string, raw: unknown, permission: Permission) {
    const choice = fixtureAdditionChoiceSchema.safeParse(raw);
    if (!choice.success) return null;
    const { source, kind } = choice.data;
    return createFixtureAdditionPreview(async () => {
      const evidence = await observe(actor, source, kind, permission, true);
      return evidence.state === "available" ? evidence.value : null;
    })(actor, choice.data);
  }
  async function simulate(
    actor: string,
    raw: unknown,
    permission: Permission,
    scope = actor,
  ) {
    return simulateAddition(scope, raw, async (choice) => {
      const current = await addition(actor, choice, permission);
      return !permission.signal.aborted &&
        (await permission.stillSignedIn()) &&
        !permission.signal.aborted
        ? current
        : null;
    });
  }
  return {
    references,
    destination,
    addition,
    simulate,
    catalogueSearch: library.search,
    cataloguePreview: library.preview,
    discovery,
  };
}
