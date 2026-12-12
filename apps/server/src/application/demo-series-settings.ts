import {
  exactDemoSeriesStatus,
  previewDemoSeriesSettings,
  type DemoSeriesSelection,
  type DemoLibraryResult,
  type DemoSeriesSettingsChoice,
} from "@arrpilot/core";
import { projectArrDefaultReferences } from "./arr-default-references.js";

export function createDemoSeriesSettings(
  readLibrary: (userId: string) => Promise<DemoLibraryResult | null>,
  readReferences: (source: string) => Promise<unknown>,
) {
  return async (
    userId: string,
    selection: DemoSeriesSelection,
    choice: DemoSeriesSettingsChoice,
  ) => {
    async function visible() {
      const library = await readLibrary(userId);
      return (
        library !== null &&
        exactDemoSeriesStatus(library, selection) === "available"
      );
    }
    if (!(await visible())) return null;
    const source = selection.source;
    const refs = projectArrDefaultReferences(
      await readReferences(source).catch(() => null),
    );
    // The local read lease remains serial. Recheck exact identity and grants
    // after the internal, strictly fixture-only reference read.
    if (!(await visible())) return null;
    return previewDemoSeriesSettings(
      source,
      refs === null
        ? null
        : {
            source,
            profiles: refs.profiles.map(({ id, name }) => ({
              id,
              label: name,
            })),
            folders: refs.folders.map(({ id, path }) => ({ id, label: path })),
          },
      choice,
    );
  };
}
export type DemoSeriesSettingsReader = ReturnType<
  typeof createDemoSeriesSettings
>;
