import {
  demoProfileLabel,
  integer32,
  maxDemoMatchedRadarrFormats,
  type DemoMatchedRadarrFormat,
  readDemoNativeFilmProfile,
  type DemoNativeFilmProfile,
} from "@arrpilot/core";

import {
  projectDemoRadarrRank,
  type NativeRank,
} from "./demo-radarr-native-rank.js";

type FormatPoints = { name: string; score: number };
type ObservedProfile = DemoNativeFilmProfile & {
  ranks?: NativeRank[] | null;
  formatPoints: ReadonlyMap<number, FormatPoints> | null;
};

function projectFormatPoints(
  value: unknown,
): ReadonlyMap<number, FormatPoints> | null {
  if (!Array.isArray(value) || value.length > maxDemoMatchedRadarrFormats)
    return null;
  const result = new Map<number, FormatPoints>();
  for (const item of value as unknown[]) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("format" in item && "name" in item && "score" in item) ||
      !integer32(item.format) ||
      item.format < 1 ||
      result.has(item.format) ||
      !demoProfileLabel(item.name) ||
      !integer32(item.score)
    )
      return null;
    result.set(item.format, { name: item.name, score: item.score });
  }
  return result;
}

export function linkDemoRadarrFormatPoints(
  formats: readonly DemoMatchedRadarrFormat[] | undefined,
  points: ReadonlyMap<number, FormatPoints> | null | undefined,
) {
  return (
    formats?.map(({ id, name }) => {
      const entry = points?.get(id);
      return {
        id,
        name,
        configuredPoints: entry?.name === name ? entry.score : null,
      };
    }) ?? null
  );
}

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
      formatPoints: projectFormatPoints(
        "formatItems" in raw ? raw.formatItems : undefined,
      ),
    });
  }
  return result;
}
