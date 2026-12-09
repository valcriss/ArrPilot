export type DemoNativeFilmProfile = {
  id: number;
  name: string;
  cutoff: number;
  cutoffName: string | null;
  upgradeAllowed: boolean;
  minFormatScore: number;
  cutoffFormatScore: number;
};

function integer32(value: unknown): value is number {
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
