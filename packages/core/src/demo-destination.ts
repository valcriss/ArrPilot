import type { DemoHealthResult } from "./demo-health.js";

type Source = Pick<
  DemoHealthResult["sources"][number],
  "id" | "kind" | "state"
>;
type DestinationChoice = {
  kind: Source["kind"];
  explicit?: string;
  preference?: string;
  installationDefault?: string;
};
type Priority = "explicit" | "preference" | "installation-default" | "only";
type DestinationPreview =
  | { state: "selected"; id: string; reason: Priority }
  | { state: "explicit-unavailable" | "choose" | "none" };

/** A read-only preview over the authenticated user's already filtered fixture
 * snapshot. Not a permission check or authorization for any Arr operation. */
export function previewDemoDestination(
  sources: readonly Source[],
  choice: DestinationChoice,
): DestinationPreview {
  const available = sources
    .filter(({ kind, state }) => kind === choice.kind && state === "available")
    .map(({ id }) => id);
  const selected = (id: string, reason: Priority): DestinationPreview => ({
    state: "selected",
    id,
    reason,
  });
  if (choice.explicit !== undefined) {
    return available.includes(choice.explicit)
      ? selected(choice.explicit, "explicit")
      : { state: "explicit-unavailable" };
  }
  if (choice.preference !== undefined && available.includes(choice.preference))
    return selected(choice.preference, "preference");
  if (
    choice.installationDefault !== undefined &&
    available.includes(choice.installationDefault)
  )
    return selected(choice.installationDefault, "installation-default");
  if (available.length === 1 && available[0] !== undefined)
    return selected(available[0], "only");
  return { state: available.length === 0 ? "none" : "choose" };
}
