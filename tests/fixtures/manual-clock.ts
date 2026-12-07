import type { Clock } from "@arrpilot/core";

export function manualClock(
  initial: Date,
): Clock & { advance(ms: number): void } {
  let instant = initial.getTime();
  if (!Number.isFinite(instant))
    throw new RangeError("Fixture clock requires a valid date");

  return {
    now: () => new Date(instant),
    advance(ms) {
      const next = new Date(instant + ms).getTime();
      if (!Number.isSafeInteger(ms) || ms < 0 || !Number.isFinite(next)) {
        throw new RangeError("Fixture clock requires a valid nonnegative step");
      }
      instant = next;
    },
  };
}
