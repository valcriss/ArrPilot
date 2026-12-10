/** A positive, exactly representable declared byte count; 0 means unreported. */
export function readDemoFileSize(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}

export function demoFileSizeDelta(
  advertised: number | null,
  present: number | null,
): number | null {
  return advertised === null || present === null ? null : advertised - present;
}
