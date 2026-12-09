import { demoProfileLabel, integer32 } from "./demo-native-film-profile.js";

export const maxDemoMatchedRadarrFormats = 128;
export type DemoMatchedRadarrFormat = { id: number; name: string };

/** Only the file resource's declared identities, not format definitions.
 * Reject the entire ambiguous list instead of reporting a false subset. */
export function readDemoMatchedRadarrFormats(
  value: unknown,
): DemoMatchedRadarrFormat[] | null {
  if (!Array.isArray(value) || value.length > maxDemoMatchedRadarrFormats)
    return null;
  const seen = new Set<number>();
  const result: DemoMatchedRadarrFormat[] = [];
  for (const item of value as unknown[]) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("id" in item && "name" in item) ||
      !integer32(item.id) ||
      item.id < 1 ||
      seen.has(item.id) ||
      !demoProfileLabel(item.name)
    )
      return null;
    seen.add(item.id);
    result.push({ id: item.id, name: item.name });
  }
  return result;
}
