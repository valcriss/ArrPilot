import manifest from "../package.json" with { type: "json" };

const numericVersion =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/u;

/** Only package metadata: never an environment override or readiness claim. */
export function readProductVersion(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 64 ||
    !numericVersion.test(value) ||
    value.trim() !== value
  ) {
    throw new Error("Unusable product version");
  }
  return value;
}

export const productVersion = readProductVersion(manifest.version);
