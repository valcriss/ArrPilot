import type { DemoCalendar } from "@arrpilot/core";
import { expect, test } from "vitest";
import { createDemoDigestPreferences } from "./demo-digest-preferences.js";

const east = {
  id: "sonarr-east",
  kind: "sonarr",
  status: "available",
} as const;
const west = {
  id: "radarr-west",
  kind: "radarr",
  status: "available",
} as const;
const calendar = (sources: DemoCalendar["sources"]): DemoCalendar => ({
  asOf: "2026-12-10",
  sources,
  events: [],
});
const simulated = () => Date.UTC(2026, 11, 10, 13, 15);
const selection = {
  source: east.id,
  cadence: "weekly",
  time: "07:45",
  zone: "Europe/Paris",
  kind: "schedule-changed",
};

test("settings are isolated by fixture account and lost grants do not fall back to another source", async () => {
  let visible = calendar([east]);
  const preferences = createDemoDigestPreferences(
    async (owner) =>
      owner === "test-observer"
        ? visible
        : owner === "test-admin"
          ? calendar([east, west])
          : null,
    simulated,
  );
  expect((await preferences.read("test-observer"))?.preference).toBeNull();
  expect(await preferences.save("test-observer", selection)).toEqual({
    sources: [east.id],
    selectionUnavailable: false,
    simulation: {
      referenceAt: "2026-12-10T13:15:00.000Z",
      nextAt: "2026-12-14T06:45:00.000Z",
    },
    preference: selection,
  });
  expect((await preferences.read("test-admin"))?.preference).toBeNull();
  expect(
    await preferences.save("test-observer", { ...selection, source: west.id }),
  ).toBeNull();
  expect(
    await preferences.save("test-admin", { ...selection, source: west.id }),
  ).not.toBeNull();

  visible = calendar([west]);
  expect(await preferences.read("test-observer")).toEqual({
    sources: [west.id],
    selectionUnavailable: true,
    preference: null,
    simulation: null,
  });
  expect(await preferences.read("disabled")).toBeNull();
});

test("rejects malformed or out-of-range settings and does not change a saved selection", async () => {
  const preferences = createDemoDigestPreferences(
    async () => calendar([east]),
    simulated,
  );
  expect(await preferences.save("test", selection)).not.toBeNull();
  for (const invalid of [
    [],
    null,
    { ...selection, cadence: "hourly" },
    { ...selection, time: "24:00" },
    { ...selection, time: "09:60" },
    { ...selection, zone: "Not/AZone" },
    { ...selection, kind: "never-observed" },
    { ...selection, accountId: "another" },
  ])
    expect(await preferences.save("test", invalid)).toBeNull();
  expect((await preferences.read("test"))?.preference).toEqual(selection);
});
