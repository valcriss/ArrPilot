import { expect, test } from "vitest";
import {
  isDemoBroadcastInstant,
  normalizeDemoBroadcastInstant,
  demoBroadcastFormatter,
} from "./demo-calendar-time.js";

test("keeps explicitly timed Sonarr evidence without inventing time, offsets or invalid dates", () => {
  expect(normalizeDemoBroadcastInstant("2026-11-30T00:15:00Z")).toBe(
    "2026-11-30T00:15:00.000Z",
  );
  expect(
    normalizeDemoBroadcastInstant("2024-02-29T13:21:05.1234567+00:00"),
  ).toBe("2024-02-29T13:21:05.123Z");
  expect(isDemoBroadcastInstant("2024-02-29T13:21:05.123Z")).toBe(true);
  expect(isDemoBroadcastInstant("2024-02-29T13:21:05Z")).toBe(false);
  for (const bad of [
    123,
    "2026-11-30",
    "2026-11-30T00:15:00",
    "2026-11-30T00:15:00+01:00",
    "2026-11-30T24:00:00Z",
    "2026-11-30T00:15:60Z",
    "2026-11-30T00:15:00Z\n",
    "2026-02-29T00:15:00Z",
  ]) {
    expect(normalizeDemoBroadcastInstant(bad)).toBeNull();
    expect(isDemoBroadcastInstant(bad)).toBe(false);
  }
});

test("displays midnight crossing and distinguishes the repeated Paris hour by its UTC offset", () => {
  const instant = new Date("2026-11-30T00:15:00.000Z");
  const inParis = demoBroadcastFormatter("en-GB", "Europe/Paris");
  const inCalifornia = demoBroadcastFormatter("en-GB", "America/Los_Angeles");
  expect(inParis.format(instant)).toContain("30 November 2026 at 01:15");
  expect(inCalifornia.format(instant)).toContain("29 November 2026 at 16:15");
  const assertParts = (iso: string, hour: string, timeZoneName: string) => {
    const parts = inParis.formatToParts(new Date(iso));
    expect(parts).toContainEqual({ type: "hour", value: hour });
    expect(parts).toContainEqual({ type: "timeZoneName", value: timeZoneName });
  };
  assertParts("2026-03-29T00:30:00Z", "01", "GMT+1");
  assertParts("2026-03-29T01:30:00Z", "03", "GMT+2");
  assertParts("2026-10-25T00:30:00Z", "02", "GMT+2");
  assertParts("2026-10-25T01:30:00Z", "02", "GMT+1");
});
