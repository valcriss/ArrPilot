type NativeReference = Readonly<{ source: string; id: number }>;
type Priorities = Readonly<{
  explicit?: NativeReference;
  preference?: NativeReference;
  instanceDefault?: NativeReference;
}>;
type Option = Readonly<{ id: number; label: string }>;
export type DemoDestinationCatalog = Readonly<{
  source: string;
  profiles: readonly Option[];
  folders: readonly Option[];
}>;
type Decision =
  | {
      state: "selected";
      option: Option;
      reason: "explicit" | "preference" | "instance-default";
    }
  | { state: "explicit-unavailable" | "not-configured" };

function decide(
  source: string,
  options: readonly Option[],
  { explicit, preference, instanceDefault }: Priorities,
): Decision {
  const match = (ref?: NativeReference) =>
    ref?.source === source
      ? options.find(({ id }) => id === ref.id)
      : undefined;
  if (explicit !== undefined) {
    const option = match(explicit);
    return option
      ? { state: "selected", option, reason: "explicit" }
      : { state: "explicit-unavailable" };
  }
  const preferred = match(preference);
  if (preferred)
    return { state: "selected", option: preferred, reason: "preference" };
  const fallback = match(instanceDefault);
  return fallback
    ? { state: "selected", option: fallback, reason: "instance-default" }
    : { state: "not-configured" };
}

/** For the demo preview only: native IDs are scoped to a previously selected
 * visible destination. This decision never permits writes. */
export function previewDemoDestinationSettings(
  source: string,
  catalog: DemoDestinationCatalog,
  { profile, folder }: { profile: Priorities; folder: Priorities },
) {
  if (catalog.source !== source)
    return { state: "catalog-unavailable" } as const;
  return {
    state: "preview",
    profile: decide(source, catalog.profiles, profile),
    folder: decide(source, catalog.folders, folder),
  } as const;
}
