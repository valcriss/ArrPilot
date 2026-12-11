import type { DemoMovieRegistration } from "./demo-movie-registration.js";

export const demoMoviePreparationFields = [
  "profile",
  "folder",
  "intent",
  "minimumAvailability",
] as const;
export type DemoMoviePreparationField =
  (typeof demoMoviePreparationFields)[number];

export type DemoMovieSettingsFacts = Readonly<{
  profile: boolean;
  folder: boolean;
}> | null;

type PreparationSummary =
  | { state: "already-registered" }
  | { state: "registration-unverified" }
  | { state: "settings-unavailable" }
  | { state: "missing-choices"; missing: readonly DemoMoviePreparationField[] }
  | { state: "consultative-only" };

/** A display summary, not an execution readiness check or authorization. */
export function summarizeDemoMoviePreparation({
  registration,
  settings,
  intent,
  minimumAvailability,
}: {
  registration: DemoMovieRegistration;
  settings: DemoMovieSettingsFacts;
  intent: boolean;
  minimumAvailability: boolean;
}): PreparationSummary {
  if (registration.state === "registered")
    return { state: "already-registered" };
  if (registration.state !== "not-registered")
    return { state: "registration-unverified" };
  if (settings === null) return { state: "settings-unavailable" };
  const declared = { ...settings, intent, minimumAvailability };
  const missing = demoMoviePreparationFields.filter(
    (field) => !declared[field],
  );
  return missing.length
    ? { state: "missing-choices", missing }
    : { state: "consultative-only" };
}
