import { demoSourceIdPattern } from "./demo-library.js";
import {
  demoCalendarTimeZones,
  type DemoCalendarTimeZone,
} from "./demo-calendar-time.js";
import {
  demoInboxKinds,
  type DemoInboxKind,
} from "./demo-observation-inbox.js";

export const demoDigestPreferencePath =
  "/api/v1/demo/library/digest-preference";
export const demoDigestModes = ["off", "daily", "weekly"] as const;
export type DemoDigestPreference = Readonly<{
  source: string;
  kind: DemoInboxKind | "all";
  cadence: (typeof demoDigestModes)[number];
  time: string;
  zone: DemoCalendarTimeZone;
}>;

export function readDemoDigestPreference(
  input: unknown,
): DemoDigestPreference | null {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    return null;
  const object = input as Record<string, unknown>;
  if (Object.keys(object).length !== 5) return null;
  const { source, kind, cadence, time, zone } = object;
  const validKind =
    kind === "all"
      ? "all"
      : demoInboxKinds.find((candidate) => candidate === kind);
  const validCadence = demoDigestModes.find(
    (candidate) => candidate === cadence,
  );
  const validZone = demoCalendarTimeZones.find(
    (candidate) => candidate === zone,
  );
  return typeof source === "string" &&
    demoSourceIdPattern.test(source) &&
    validKind !== undefined &&
    validCadence !== undefined &&
    validZone !== undefined &&
    typeof time === "string" &&
    /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/u.test(time)
    ? { source, kind: validKind, cadence: validCadence, time, zone: validZone }
    : null;
}
