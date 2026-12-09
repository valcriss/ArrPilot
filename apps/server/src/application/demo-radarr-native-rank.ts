import type {
  DemoNativeFilmProfile,
  DemoNativeQualityState,
} from "@arrpilot/core";

export type NativeRank = {
  groupId?: number;
  qualityIds: number[];
  allowed: boolean;
};

function id(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 2147483647
  );
}

function qualityId(value: unknown): number | undefined {
  return typeof value === "object" &&
    value !== null &&
    "id" in value &&
    id(value.id)
    ? value.id
    : undefined;
}

/** Preserve native top-level order. The allowed flag of the *group*, not a
 * child item, controls allowed status when a quality belongs to a group. */
export function projectDemoRadarrRank(
  items: readonly unknown[],
): NativeRank[] | null {
  const ranks: NativeRank[] = [];
  const identifiers = new Set<number>();
  const add = (value: number) => {
    if (identifiers.has(value)) return false;
    identifiers.add(value);
    return true;
  };
  if (items.length === 0 || items.length > 80) return null;
  let positionCount = 0;
  for (const raw of items) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("allowed" in raw && "quality" in raw && "items" in raw) ||
      typeof raw.allowed !== "boolean" ||
      !Array.isArray(raw.items) ||
      raw.items.length > 80
    )
      return null;
    const leaf = qualityId(raw.quality);
    if (raw.items.length === 0) {
      if (leaf === undefined || !add(leaf)) return null;
      ranks.push({ qualityIds: [leaf], allowed: raw.allowed });
      positionCount += 1;
    } else {
      if (
        raw.quality !== null ||
        !("id" in raw) ||
        !id(raw.id) ||
        raw.id === 0 ||
        !add(raw.id)
      )
        return null;
      const qualityIds: number[] = [];
      for (const member of raw.items as unknown[]) {
        const quality =
          typeof member === "object" &&
          member !== null &&
          "quality" in member &&
          "items" in member &&
          Array.isArray(member.items) &&
          member.items.length === 0
            ? qualityId(member.quality)
            : undefined;
        if (quality === undefined || !add(quality)) return null;
        qualityIds.push(quality);
      }
      ranks.push({ groupId: raw.id, qualityIds, allowed: raw.allowed });
      positionCount += qualityIds.length;
    }
    if (positionCount > 160) return null;
  }
  return ranks;
}

export function classifyDemoRadarrNativeQuality(
  profile: DemoNativeFilmProfile | undefined,
  ranks: readonly NativeRank[] | null | undefined,
  nativeId: number | undefined,
): DemoNativeQualityState {
  if (
    profile === undefined ||
    !ranks ||
    nativeId === undefined ||
    nativeId <= 0
  )
    return "unknown";
  const position = ranks.findIndex(({ qualityIds }) =>
    qualityIds.includes(nativeId),
  );
  const rank = ranks[position];
  if (!rank) return "unknown";
  if (!rank.allowed) return "not-allowed";
  const cutoff = profile.upgradeAllowed
    ? ranks.findIndex(
        ({ groupId, qualityIds }) =>
          groupId === profile.cutoff || qualityIds.includes(profile.cutoff),
      )
    : ranks.findIndex(({ allowed }) => allowed);
  // A cut-off not represented by an allowed native entry is inconsistent.
  if (!ranks[cutoff]?.allowed) return "unknown";
  return position < cutoff ? "below-cutoff" : "meets-cutoff";
}
