import type { DemoCalendar } from "@arrpilot/core";
import { expect, test } from "vitest";
import { createDemoObservationReadState } from "./demo-observation-read-state.js";

const source = {
  id: "sonarr-east",
  kind: "sonarr",
  status: "available",
} as const;
const other = {
  id: "radarr-west",
  kind: "radarr",
  status: "unavailable",
} as const;
const episode = {
  id: "archive:broadcast",
  kind: "broadcast",
  date: "2026-12-13",
  season: 1,
  episode: 2,
  copies: [
    {
      source: source.id,
      mediaId: 21,
      nativeEpisodeId: 102,
      title: "L’Archive",
      monitored: true,
      hasFile: true,
      announcedOn: "2026-12-13",
      broadcastAt: null,
      previousSchedule: {
        date: "2026-12-12",
        dateOrigin: "reported",
        broadcastAt: null,
      },
    },
  ],
} satisfies DemoCalendar["events"][number];
const calendar: DemoCalendar = {
  asOf: "2026-12-10",
  sources: [source, other],
  events: [episode],
  comparisonSources: [source.id],
  newFiles: [
    {
      source: source.id,
      kind: "episode",
      title: "L’Archive",
      mediaId: 21,
      nativeEpisodeId: 102,
      season: 1,
      episode: 2,
    },
  ],
};

test("reading is side-effect-free, marking is individual and idempotent, and accounts are isolated", async () => {
  const service = createDemoObservationReadState(async () => ({
    generation: 1,
    calendar,
  }));
  const admin = await service.read("admin");
  expect(admin).toMatchObject({
    coverage: "partial",
    unread: 2,
    items: [{ read: false }, { read: false }],
  });
  expect(await service.read("admin")).toEqual(admin);
  const id = admin!.items[0]!.id;
  expect(await service.markRead("observer", id)).toBe(false);
  expect(
    await Promise.all([
      service.markRead("admin", id),
      service.markRead("admin", id),
    ]),
  ).toEqual([true, true]);
  expect(await service.read("admin")).toMatchObject({
    unread: 1,
    items: [{ id, read: true }, { read: false }],
  });
  expect(await service.read("observer")).toMatchObject({ unread: 2 });
  const filtered = await service.read("admin", {
    source: source.id,
    kind: "file-appeared",
  });
  expect(filtered).toMatchObject({
    coverage: "complete",
    unread: 0,
    items: [{ id, read: true }],
  });
  expect(await service.read("admin", { source: other.id })).toMatchObject({
    coverage: "unavailable",
    unread: null,
    items: [],
  });
});

test("rechecks source rights and rejects identifiers from an earlier pair even if the change repeats", async () => {
  let visible = calendar;
  let generation = 1;
  const service = createDemoObservationReadState(async (owner) =>
    owner === "observer" ? { generation, calendar: visible } : null,
  );
  const before = (await service.read("observer"))!;
  const id = before.items[0]!.id;
  expect(await service.markRead("observer", id)).toBe(true);
  visible = { asOf: calendar.asOf, sources: [other], events: [] };
  expect(await service.read("observer")).toMatchObject({
    unread: null,
    items: [],
  });
  expect(await service.markRead("observer", id)).toBe(false);
  expect(await service.read("disabled")).toBeNull();
  expect(await service.markRead("disabled", id)).toBe(false);
  visible = calendar;
  ++generation;
  const after = (await service.read("observer"))!;
  expect(after.unread).toBe(2);
  expect(after.items[0]?.id).not.toBe(id);
  expect(await service.markRead("observer", id)).toBe(false);
  expect(await service.markRead("observer", after.items[0]!.id)).toBe(true);
  --generation; // a stale observation cannot roll back the flag state
  expect(await service.read("observer")).toBeNull();
  expect(await service.markRead("observer", id)).toBe(false);
});

test("validates the pair and distinguishes a known empty comparison from missing data", async () => {
  let generation = 0;
  const service = createDemoObservationReadState(async () => ({
    generation,
    calendar: {
      asOf: calendar.asOf,
      sources: [source],
      comparisonSources: [source.id],
      events: [],
    },
  }));
  expect(await service.read("demo")).toMatchObject({
    coverage: "complete",
    unread: 0,
    items: [],
  });
  expect(await service.read("")).toBeNull();
  expect(await service.markRead("demo", "not-an-id")).toBe(false);
  generation = NaN;
  expect(await service.read("demo")).toBeNull();
});

test("marks only the submitted pair as an atomic batch and rejects stale or unauthorized members", async () => {
  let generation = 1;
  const service = createDemoObservationReadState(async () => ({
    generation,
    calendar,
  }));
  const view = (await service.read("owner"))!;
  const ids = view.items.map(({ id }) => id);
  const foreign = (await service.read("other"))!.items[0]!.id;
  expect(await service.markRead("owner", [ids[0]!, foreign])).toBe(false);
  expect(await service.markRead("owner", [ids[0]!, ids[0]!])).toBe(false);
  expect(await service.markRead("owner", [])).toBe(false);
  expect(
    await service.markRead(
      "owner",
      Array.from({ length: 129 }, () => ids[0]!),
    ),
  ).toBe(false);
  expect(await service.read("owner")).toEqual(view);
  expect(await service.markRead("owner", ids)).toBe(true);
  expect(await service.markRead("owner", ids)).toBe(true);
  expect(await service.read("owner")).toMatchObject({ unread: 0 });
  expect(await service.read("other")).toMatchObject({ unread: 2 });
  ++generation;
  const fresh = (await service.read("owner"))!;
  expect(await service.markRead("owner", [fresh.items[0]!.id, ids[1]!])).toBe(
    false,
  );
  expect(await service.read("owner")).toEqual(fresh);
});
