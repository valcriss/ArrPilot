export const demoNativeQualityStates = [
  "meets-cutoff",
  "below-cutoff",
  "not-allowed",
  "unknown",
] as const;
export type DemoNativeQualityState = (typeof demoNativeQualityStates)[number];
export type DemoNativeQuality = {
  id: number | null;
  state: DemoNativeQualityState;
};

export function readDemoNativeQuality(
  value: unknown,
): DemoNativeQuality | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value && "state" in value) ||
    (value.id !== null && (!integer32(value.id) || value.id < 1))
  )
    return null;
  const state = demoNativeQualityStates.find((state) => state === value.state);
  if (state === undefined || (value.id === null && state !== "unknown"))
    return null;
  return { id: value.id, state };
}

export type DemoNativeFilmProfile = {
  id: number;
  name: string;
  cutoff: number;
  cutoffName: string | null;
  upgradeAllowed: boolean;
  minFormatScore: number;
  cutoffFormatScore: number;
};

export function integer32(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= -2147483648 &&
    value <= 2147483647
  );
}

export function demoProfileLabel(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 160 &&
    !/[\p{Cc}\p{Cf}]/u.test(value)
  );
}

export function readDemoNativeFilmProfile(
  value: unknown,
): DemoNativeFilmProfile | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !(
      "id" in value &&
      "name" in value &&
      "cutoff" in value &&
      "cutoffName" in value &&
      "upgradeAllowed" in value &&
      "minFormatScore" in value &&
      "cutoffFormatScore" in value
    ) ||
    !integer32(value.id) ||
    value.id < 1 ||
    !demoProfileLabel(value.name) ||
    !integer32(value.cutoff) ||
    value.cutoff < 0 ||
    (value.cutoffName !== null && !demoProfileLabel(value.cutoffName)) ||
    typeof value.upgradeAllowed !== "boolean" ||
    !integer32(value.minFormatScore) ||
    !integer32(value.cutoffFormatScore)
  )
    return null;
  const {
    id,
    name,
    cutoff,
    cutoffName,
    upgradeAllowed,
    minFormatScore,
    cutoffFormatScore,
  } = value;
  return {
    id,
    name,
    cutoff,
    cutoffName,
    upgradeAllowed,
    minFormatScore,
    cutoffFormatScore,
  };
}
