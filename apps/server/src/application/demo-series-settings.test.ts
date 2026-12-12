import { expect, test, vi } from "vitest";
import type { DemoLibraryResult } from "@arrpilot/core";
import { createDemoSeriesSettings } from "./demo-series-settings.js";

const media = { id: 21, title: "L’Éclipse", year: 2023, monitored: false };
const selection = {
  source: "sonarr-east",
  seriesId: 21,
  title: media.title,
  year: media.year,
};
const accessible: DemoLibraryResult = {
  sources: [
    {
      id: selection.source,
      kind: "sonarr",
      status: "available",
      library: { series: [media] },
    },
  ],
};
const references = {
  profiles: [{ id: 11, name: "HD · Est" }],
  folders: [{ id: 31, path: "/demo/est" }],
};

test("only the correct authorized copy reads its references; type and choices stay explicit", async () => {
  const read = vi.fn(async () => references);
  const scope = vi.fn(async () => accessible);
  const preview = createDemoSeriesSettings(scope, read);
  expect(
    await preview("local", selection, {
      seriesType: "anime",
      profileId: 11,
      folderId: 32,
    }),
  ).toEqual({
    source: selection.source,
    observedType: null,
    requestedType: "anime",
    catalogue: {
      source: selection.source,
      profiles: [{ id: 11, label: "HD · Est" }],
      folders: [{ id: 31, label: "/demo/est" }],
    },
    profile: "selected",
    folder: "not-observed",
  });
  expect(read).toHaveBeenCalledExactlyOnceWith(selection.source);
  expect(scope.mock.calls).toHaveLength(2);
  expect(
    await preview("local", { ...selection, title: "Wrong" }, {}),
  ).toBeNull();
  expect(
    await preview("local", { ...selection, source: "sonarr-main" }, {}),
  ).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
});

test("rechecking the grant after a reference read hides revoked choices", async () => {
  const scope = vi
    .fn()
    .mockResolvedValueOnce(accessible)
    .mockResolvedValueOnce({ sources: [] });
  const revoked = createDemoSeriesSettings(scope, async () => references);
  expect(await revoked("local", selection, { seriesType: "daily" })).toBeNull();
  const unavailable = createDemoSeriesSettings(
    async () => accessible,
    async () => {
      throw new Error("offline");
    },
  );
  expect(
    await unavailable("local", selection, { profileId: 11 }),
  ).toMatchObject({
    catalogue: null,
    observedType: null,
    requestedType: null,
    profile: "unavailable",
    folder: "not-requested",
  });
});

test("the review reads seasons for the exact selection and rechecks access last", async () => {
  const readSeasons = vi.fn(async () => ({
    observation: "observed" as const,
    seasons: [0, 2],
  }));
  const scope = vi.fn(async () => accessible);
  const review = createDemoSeriesSettings(
    scope,
    async () => references,
    readSeasons,
  );
  const choice = {
    seriesType: "daily",
    profileId: 11,
    folderId: 31,
    reviewSeasons: [2],
  } as const;
  expect(await review("local", selection, choice)).toMatchObject({
    review: { state: "consultative", seasons: [2], capability: "not-verified" },
  });
  expect(readSeasons).toHaveBeenCalledExactlyOnceWith("local", selection);
  expect(scope.mock.invocationCallOrder[1]).toBeGreaterThan(
    readSeasons.mock.invocationCallOrder[0]!,
  );
  const revoked = createDemoSeriesSettings(
    vi
      .fn()
      .mockResolvedValueOnce(accessible)
      .mockResolvedValueOnce({ sources: [] }),
    async () => references,
    readSeasons,
  );
  expect(await revoked("local", selection, choice)).toBeNull();
  const noCopy = createDemoSeriesSettings(
    scope,
    async () => references,
    async () => null,
  );
  expect(await noCopy("local", selection, choice)).toBeNull();
  await review("local", selection, {});
  expect(readSeasons).toHaveBeenCalledTimes(2);
});
