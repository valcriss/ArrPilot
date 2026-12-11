import { demoSourceIdPattern } from "./demo-library.js";

export const demoDestinationSettingsPath = "/api/v1/demo/destination-settings";

// IDs used solely in the opt-in destination fixtures.
export const demoDestinationFixtureDefaults = {
  profile: 11,
  alternateProfile: 12,
  folder: 31,
  alternateFolder: 32,
} as const;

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
export function readDemoDestinationCatalog(
  value: unknown,
): DemoDestinationCatalog | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("source" in value && "profiles" in value && "folders" in value) ||
    typeof value.source !== "string" ||
    !demoSourceIdPattern.test(value.source)
  )
    return null;
  function rows(input: unknown, length: number): Option[] | null {
    if (!Array.isArray(input) || input.length > 64) return null;
    const result: Option[] = [];
    const seen = new Set<number>();
    for (const row of input as unknown[]) {
      if (
        typeof row !== "object" ||
        row === null ||
        !("id" in row && "label" in row) ||
        typeof row.id !== "number" ||
        !Number.isInteger(row.id) ||
        row.id < 1 ||
        row.id > 2_147_483_647 ||
        seen.has(row.id) ||
        typeof row.label !== "string" ||
        !row.label.trim() ||
        row.label.length > length
      )
        return null;
      result.push({ id: row.id, label: row.label });
      seen.add(row.id);
    }
    return result;
  }
  const profiles = rows(value.profiles, 120);
  const folders = rows(value.folders, 256);
  return profiles && folders
    ? { source: value.source, profiles, folders }
    : null;
}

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
