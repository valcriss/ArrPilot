export const demoQueueObservations = ["observed", "unavailable"] as const;
export type DemoQueueObservation = (typeof demoQueueObservations)[number];

export function isDemoQueueObservation(
  value: unknown,
): value is DemoQueueObservation {
  return value === "observed" || value === "unavailable";
}
