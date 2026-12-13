import { expect, test, vi } from "vitest";
import { createFixtureTitleDiscoveryPreview } from "./fixture-title-discovery-preview.js";

const source = "sonarr-test";
const kind = "sonarr" as const;
const profile = { id: 11, name: "HD" };
const folder = { id: 31, path: "/demo/sonarr" };
const title = "Iles";
const row = {
  tvdbId: 32,
  title: "Îles",
  year: 2020,
  seasons: [{ seasonNumber: 0 }, { seasonNumber: 2 }],
};
const available = {
  state: "available" as const,
  lookup: [row],
  references: {
    source,
    kind,
    profiles: { state: "available" as const, rows: [profile] },
    folders: { state: "available" as const, rows: [folder] },
  },
  registration: {
    source,
    kind,
    rows: [] as { nativeId: number; canonicalId: number }[],
  },
};
const input = {
  source,
  kind,
  query: { title },
  profile,
  folder,
  intent: {
    kind,
    mode: "manual-later",
    seasons: { mode: "all", includeSpecials: false },
    futureSeasons: false,
  },
};

test("searches fixture candidates and rechecks catalogue, destination, and observed scope before preview", async () => {
  const read = vi.fn(async () => available);
  const allow = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  const discover = createFixtureTitleDiscoveryPreview(read);
  const found = await discover.search("owner", { source, kind, title }, allow);
  if (found?.state !== "observed") throw new Error("Missing observation");
  const choice = { ...input, selected: found.candidates[0] };
  expect(await discover.preview("owner", choice, allow)).toMatchObject({
    source,
    mode: "preview-only",
    candidate: { id: 32, year: 2020, seasons: [0, 2] },
    destination: { state: "confirmed" },
    registration: { state: "not-observed" },
    intent: { state: "described", numbers: [2] },
  });
  expect(read.mock.calls).toEqual([
    ["owner", { source, kind, title }, allow, false],
    ["owner", { source, kind, title }, allow, true],
  ]);
  read.mockResolvedValueOnce({
    ...available,
    registration: { source, kind, rows: [{ nativeId: 21, canonicalId: 32 }] },
  });
  expect(await discover.preview("owner", choice, allow)).toMatchObject({
    registration: { state: "existing", nativeId: 21 },
    intent: { state: "existing-unchanged" },
  });
  expect(
    await discover.preview(
      "owner",
      { ...choice, profile: { ...profile, name: "Stale" } },
      allow,
    ),
  ).toMatchObject({
    destination: { state: "needs-review" },
    intent: { state: "destination-unconfirmed" },
  });
  read.mockResolvedValueOnce({
    ...available,
    lookup: [{ ...row, year: 2021 }],
  });
  expect(await discover.preview("owner", choice, allow)).toEqual({
    source,
    kind,
    state: "changed",
  });
  read.mockRejectedValueOnce(new Error("Fixture gone"));
  expect(await discover.preview("owner", choice, allow)).toEqual({
    source,
    kind,
    state: "unavailable",
  });
});

test("conceals sources and does not return fixture details after revocation or cancellation", async () => {
  let allowed = true;
  const controller = new AbortController();
  const permission = {
    signal: controller.signal,
    stillSignedIn: async () => allowed,
  };
  const read = vi.fn(async () => {
    allowed = false;
    return available;
  });
  const discover = createFixtureTitleDiscoveryPreview(read);
  const query = { source, kind, title };
  expect(await discover.search("owner", query, permission)).toBeNull();
  expect(await discover.search("owner", query, permission)).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
  allowed = true;
  controller.abort();
  expect(await discover.search("owner", query, permission)).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
  expect(
    await createFixtureTitleDiscoveryPreview(async () => ({
      state: "hidden",
    })).search("observer", query, {
      signal: new AbortController().signal,
      stillSignedIn: async () => true,
    }),
  ).toBeNull();
});
