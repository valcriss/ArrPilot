import {
  readDemoDestinationCatalog,
  type DemoDestinationCatalog,
} from "./demo-destination-settings.js";

export const demoSeriesSettingsPath = "/api/v1/demo/library/series-settings";
export const demoSeriesTypes = ["standard", "anime", "daily"] as const;
export type DemoSeriesType = (typeof demoSeriesTypes)[number];
export const demoSeriesSettingStates = [
  "not-requested",
  "selected",
  "not-observed",
  "unavailable",
] as const;

export type DemoSeriesSettingsChoice = {
  seriesType?: DemoSeriesType | undefined;
  profileId?: number | undefined;
  folderId?: number | undefined;
};

export function previewDemoSeriesSettings(
  source: string,
  catalogue: DemoDestinationCatalog | null,
  choice: DemoSeriesSettingsChoice,
) {
  const options = catalogue?.source === source ? catalogue : null;
  function decide(
    rows: DemoDestinationCatalog["profiles"] | undefined,
    id: number | undefined,
  ) {
    if (id === undefined) return "not-requested";
    if (rows === undefined) return "unavailable";
    return rows.some((row) => row.id === id) ? "selected" : "not-observed";
  }
  return {
    source,
    observedType: null,
    requestedType: choice.seriesType ?? null,
    catalogue: options,
    profile: decide(options?.profiles, choice.profileId),
    folder: decide(options?.folders, choice.folderId),
  };
}
export type DemoSeriesSettingsPreview = ReturnType<
  typeof previewDemoSeriesSettings
>;

export function readDemoSeriesSettings(
  raw: unknown,
  source: string,
  choice: DemoSeriesSettingsChoice,
) {
  if (
    typeof raw !== "object" ||
    raw === null ||
    !("source" in raw) ||
    raw.source !== source ||
    !("catalogue" in raw) ||
    !("observedType" in raw) ||
    raw.observedType !== null ||
    !("requestedType" in raw) ||
    raw.requestedType !== (choice.seriesType ?? null) ||
    !("profile" in raw) ||
    !("folder" in raw)
  )
    return null;
  const catalogue = readDemoDestinationCatalog(raw.catalogue);
  if (raw.catalogue !== null && catalogue?.source !== source) return null;
  const result = previewDemoSeriesSettings(source, catalogue, choice);
  return raw.profile === result.profile && raw.folder === result.folder
    ? result
    : null;
}
