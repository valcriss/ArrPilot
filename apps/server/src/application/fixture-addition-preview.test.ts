import { expect, test, vi } from "vitest";
import {
  createFixtureAdditionPreview,
  fixtureAdditionPreviewSchema,
} from "./fixture-addition-preview.js";

const source = "radarr-test";
const kind = "radarr" as const;
const profile = { id: 11, name: "HD" };
const folder = { id: 31, path: "/demo/radarr" };
const choice = {
  source,
  kind,
  profile,
  folder,
  candidate: { service: "tmdb", id: 401 },
};
const evidence = {
  references: {
    source,
    kind,
    profiles: { state: "available" as const, rows: [profile] },
    folders: { state: "available" as const, rows: [folder] },
  },
  registration: { source, kind, rows: [{ nativeId: 21, canonicalId: 401 }] },
};

test("combines fixture registration with a destination without committing either", async () => {
  const read = vi.fn(async () => evidence);
  const preview = createFixtureAdditionPreview(read);
  expect(
    fixtureAdditionPreviewSchema.parse(await preview("owner", choice)),
  ).toMatchObject({
    mode: "preview-only",
    candidate: { service: "tmdb", id: 401, year: 2025 },
    registration: { state: "existing", nativeId: 21 },
    destination: { source, state: "confirmed" },
  });
  expect(read).toHaveBeenCalledExactlyOnceWith("owner", source);
  expect(
    await preview("owner", {
      ...choice,
      candidate: { service: "tmdb", id: 402 },
    }),
  ).toMatchObject({
    registration: { state: "not-observed" },
    candidate: { id: 402, year: 2026 },
  });
});

test("rejects unlisted and cross-provider choices before reading any catalogue", async () => {
  const read = vi.fn(async () => evidence);
  const preview = createFixtureAdditionPreview(read);
  expect(
    await preview("owner", {
      ...choice,
      candidate: { service: "tvdb", id: 401 },
    }),
  ).toBeNull();
  expect(
    await preview("owner", {
      ...choice,
      candidate: { service: "tmdb", id: 999 },
    }),
  ).toBeNull();
  expect(await preview("owner", { ...choice, url: "unexpected" })).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

test("conceals inaccessible sources and distinguishes unavailable catalogue from changed settings", async () => {
  const read = vi.fn(async () => ({ ...evidence, registration: null }));
  const preview = createFixtureAdditionPreview(read);
  expect(
    await preview("owner", { ...choice, profile: { ...profile, name: "Old" } }),
  ).toMatchObject({
    registration: { state: "unavailable" },
    destination: { state: "needs-review", profile: { state: "changed" } },
  });
  read.mockResolvedValueOnce({
    ...evidence,
    references: { ...evidence.references, source: "other-radarr" },
    registration: null,
  });
  expect(await preview("owner", choice)).toBeNull();
  read.mockRejectedValueOnce(new Error("not available"));
  expect(await preview("observer", choice)).toBeNull();
  expect(
    await createFixtureAdditionPreview(async () => null)("observer", choice),
  ).toBeNull();
});

test("projects the optional mode only with confirmed references and a catalogue without a matching copy", async () => {
  const film = { ...choice, intent: { kind: "radarr", mode: "manual-later" } };
  const read = vi.fn(
    async (): Promise<{
      references: typeof evidence.references;
      registration: typeof evidence.registration | null;
    }> => evidence,
  );
  const preview = createFixtureAdditionPreview(read);
  expect(await preview("owner", film)).toMatchObject({
    intent: { state: "existing-unchanged" },
  });
  read.mockResolvedValueOnce({ ...evidence, registration: null });
  expect(await preview("owner", film)).toMatchObject({
    intent: { state: "registration-unconfirmed" },
  });
  const alternate = { ...film, candidate: { service: "tmdb", id: 402 } };
  expect(
    await preview("owner", { ...alternate, profile: { id: 11, name: "Old" } }),
  ).toMatchObject({ intent: { state: "destination-unconfirmed" } });
  expect(
    fixtureAdditionPreviewSchema.parse(await preview("owner", alternate)),
  ).toMatchObject({
    intent: {
      state: "described",
      intent: { mode: "manual-later", monitored: true, initialSearch: false },
    },
  });
  const calls = read.mock.calls.length;
  expect(
    await preview("owner", {
      ...film,
      intent: {
        kind: "sonarr",
        mode: "unmonitored",
        seasons: null,
        futureSeasons: false,
      },
    }),
  ).toBeNull();
  expect(read).toHaveBeenCalledTimes(calls);
});

test("uses the chosen series fixture's metadata, without borrowing an identically named series", async () => {
  const sonarrSource = "sonarr-test";
  const request = {
    ...choice,
    source: sonarrSource,
    kind: "sonarr",
    candidate: { service: "tvdb", id: 402 },
    intent: {
      kind: "sonarr",
      mode: "monitor-only",
      seasons: { mode: "latest", count: 2, includeSpecials: true },
      futureSeasons: true,
    },
  };
  const preview = createFixtureAdditionPreview(async () => ({
    references: {
      ...evidence.references,
      source: sonarrSource,
      kind: "sonarr",
    },
    registration: { source: sonarrSource, kind: "sonarr", rows: [] },
  }));
  expect(
    fixtureAdditionPreviewSchema.parse(await preview("admin", request)),
  ).toMatchObject({
    intent: { state: "described", numbers: [0, 3, 5], futureSeasons: true },
  });
  expect(
    await preview("admin", {
      ...request,
      candidate: { service: "tvdb", id: 401 },
    }),
  ).toMatchObject({
    intent: { state: "scope-unresolved", reason: "unknown-season" },
  });
});
