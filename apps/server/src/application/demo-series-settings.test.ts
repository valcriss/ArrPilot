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
