import {
  demoProfileLabel,
  readDemoNativeFilmProfile,
  type DemoNativeFilmProfile,
} from "@arrpilot/core";

import {
  projectDemoRadarrRank,
  type NativeRank,
} from "./demo-radarr-native-rank.js";

type ObservedProfile = DemoNativeFilmProfile & { ranks?: NativeRank[] | null };

/** A descriptive projection of the native target, not a compliance decision. */
export function projectDemoRadarrNativeProfiles(
  value: unknown,
): ReadonlyMap<number, ObservedProfile> | null {
  if (!Array.isArray(value) || value.length > 32) return null;
  const result = new Map<number, ObservedProfile>();
  for (const raw of value as unknown[]) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("cutoff" in raw && "items" in raw) ||
      !Array.isArray(raw.items) ||
      raw.items.length > 80
    )
      return null;
    const matches: (string | null)[] = [];
    for (const entry of raw.items as unknown[]) {
      if (typeof entry !== "object" || entry === null) return null;
      if (
        "items" in entry &&
        Array.isArray(entry.items) &&
        entry.items.length > 0
      ) {
        if (entry.items.length > 80) return null;
        if ("id" in entry && entry.id === raw.cutoff)
          matches.push(
            "name" in entry && demoProfileLabel(entry.name) ? entry.name : null,
          );
        continue;
      }
      const quality = "quality" in entry ? entry.quality : undefined;
      if (
        typeof quality === "object" &&
        quality !== null &&
        "id" in quality &&
        quality.id === raw.cutoff
      )
        matches.push(
          "name" in quality && demoProfileLabel(quality.name)
            ? quality.name
            : null,
        );
    }
    const profile = readDemoNativeFilmProfile({
      ...raw,
      cutoffName: matches.length === 1 ? matches[0] : null,
    });
    if (profile === null || result.has(profile.id)) return null;
    result.set(profile.id, {
      ...profile,
      ranks: projectDemoRadarrRank(raw.items),
    });
  }
  return result;
}
