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

const file = {
  source: east.id,
  kind: "episode",
  title: "L’Archive",
  mediaId: 21,
  nativeEpisodeId: 102,
  season: 1,
  episode: 2,
} as const;
const comparable: DemoCalendar = {
  ...calendar([east, west]),
  events: [
    {
      id: "archive:broadcast",
      kind: "broadcast",
      date: "2026-12-13",
      season: file.season,
      episode: file.episode,
      copies: [
        {
          source: file.source,
          mediaId: file.mediaId,
          nativeEpisodeId: file.nativeEpisodeId,
          title: file.title,
          monitored: true,
          hasFile: true,
          announcedOn: "2026-12-13",
          broadcastAt: null,
        },
      ],
    },
  ],
  comparisonSources: [east.id],
  newFiles: [file],
};
const fileSelection = { ...selection, kind: "file-appeared" };
const occurrence = "2026-12-14T06:45:00.000Z";

test("one simulation per fixture account and occurrence, even on concurrent replay", async () => {
  let visible = comparable;
  const prefs = createDemoDigestPreferences(async () => visible, simulated);
  for (const owner of ["admin", "observer"])
    expect(await prefs.save(owner, fileSelection)).not.toBeNull();
  const run = (owner: string) =>
    prefs.simulate(owner, occurrence, fileSelection);
  expect(await Promise.all([run("admin"), run("admin")])).toEqual([
    { status: "simulated", at: occurrence, total: 1 },
    { status: "already-simulated", at: occurrence },
  ]);
  expect(await run("observer")).toEqual({
    status: "simulated",
    at: occurrence,
    total: 1,
  });
  visible = calendar([west]);
  expect(await run("observer")).toEqual({ status: "unavailable" });
  visible = comparable;
  await prefs.save("observer", selection);
  expect(await run("observer")).toEqual({ status: "unavailable" });
  expect(await prefs.simulate("observer", occurrence, selection)).toEqual({
    status: "already-simulated",
    at: occurrence,
  });
});

test("never runs with stale or disabled settings, a bad clock, or an incomplete scoped read", async () => {
  let visible: DemoCalendar | null = calendar([east]);
  let now = simulated();
  const prefs = createDemoDigestPreferences(
    async () => visible,
    () => now,
  );
  const missing = { status: "unavailable" };
  const run = (at = occurrence, input: unknown = fileSelection) =>
    prefs.simulate("observer", at, input);
  expect(await run()).toEqual(missing);
  expect(await run(occurrence, null)).toEqual(missing);
  await prefs.save("observer", fileSelection);
  expect(await run()).toEqual(missing); // comparison not ready
  visible = null;
  expect(await run()).toEqual(missing); // session or access removed upstream
  visible = { ...calendar([east, west]), comparisonSources: [east.id] };
  expect(await run("2026-12-13T06:45:00.000Z")).toEqual(missing);
  now = Date.parse(occurrence);
  expect(await run()).toEqual(missing); // strictly future from server clock
  now = NaN;
  expect(await run()).toEqual(missing);
  now = simulated();
  const off = { ...fileSelection, cadence: "off" };
  await prefs.save("observer", off);
  expect(await run(occurrence, off)).toEqual(missing);
  await prefs.save("observer", fileSelection);
  expect(await run()).toEqual({
    status: "simulated",
    at: occurrence,
    total: 0,
  });
});

test("bounds fixture receipts without evicting an already simulated occurrence", async () => {
  let now = simulated();
  const day = 86_400_000;
  const prefs = createDemoDigestPreferences(
    async () => comparable,
    () => now,
  );
  const daily = { ...fileSelection, cadence: "daily" };
  await prefs.save("observer", daily);
  const run = async () => {
    const data = await prefs.read("observer");
    return prefs.simulate("observer", data?.simulation?.nextAt ?? "", daily);
  };
  for (let count = 0; count < 32; count++) {
    expect(await run()).toMatchObject({ status: "simulated" });
    now += day;
  }
  expect(await run()).toEqual({ status: "unavailable" });
  now = simulated();
  expect(await run()).toMatchObject({ status: "already-simulated" });
});

test("the receipt store is not consulted without fresh scope and complete coverage", async () => {
  let visible = comparable;
  const claims: string[][] = [];
  const prefs = createDemoDigestPreferences(async () => visible, simulated, {
    claim(owner, at) {
      claims.push([owner, at]);
      return "unavailable";
    },
  });
  await prefs.save("observer", fileSelection);
  const run = () => prefs.simulate("observer", occurrence, fileSelection);
  visible = calendar([east]);
  expect(await run()).toEqual({ status: "unavailable" });
  visible = calendar([west]);
  expect(await run()).toEqual({ status: "unavailable" });
  expect(claims).toEqual([]);
  visible = comparable;
  expect(await run()).toEqual({ status: "unavailable" });
  expect(claims).toEqual([["observer", occurrence]]);
});
