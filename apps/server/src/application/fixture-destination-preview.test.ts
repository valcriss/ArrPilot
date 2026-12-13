import { expect, test, vi } from "vitest";
import {
  createFixtureDestinationPreview,
  fixtureDestinationPreviewSchema,
} from "./fixture-destination-preview.js";
import type { FixtureSourceReferences } from "./arr-default-references.js";

const choice = {
  source: "sonarr-test",
  kind: "sonarr" as const,
  profile: { id: 11, name: "Sonarr HD" },
  folder: { id: 31, path: "/demo/sonarr" },
};
const available: FixtureSourceReferences = {
  source: choice.source,
  kind: choice.kind,
  profiles: { state: "available", rows: [choice.profile] },
  folders: { state: "available", rows: [choice.folder] },
};

test("confirms an explicit exact profile and folder for one authorized source", async () => {
  const read = vi.fn(async () => available);
  const preview = createFixtureDestinationPreview(read);
  expect(
    await preview("admin", {
      ...choice,
      baseUrl: "https://not-approved.invalid",
    }),
  ).toBeNull();
  expect(read).not.toHaveBeenCalled();
  const result = await preview("admin", choice);
  expect(read).toHaveBeenCalledExactlyOnceWith("admin", choice.source);
  expect(fixtureDestinationPreviewSchema.parse(result)).toEqual({
    source: choice.source,
    kind: choice.kind,
    state: "confirmed",
    profile: { state: "confirmed", value: choice.profile },
    folder: { state: "confirmed", value: choice.folder },
  });
});

test("never borrows from another source and conceals refused access", async () => {
  const read = vi.fn(async (): Promise<FixtureSourceReferences | null> => null);
  const preview = createFixtureDestinationPreview(read);
  expect(await preview("observer", choice)).toBeNull();
  read.mockResolvedValueOnce({
    ...available,
    source: "radarr-test",
    kind: "radarr",
  });
  expect(await preview("admin", choice)).toBeNull();
  read.mockRejectedValueOnce(new Error("fixture unavailable"));
  expect(await preview("admin", choice)).toBeNull();
});

test("renamed, observed missing, and unavailable selections remain distinct", async () => {
  const read = vi.fn(async (): Promise<FixtureSourceReferences> => ({
    ...available,
    profiles: { state: "available", rows: [{ id: 11, name: "Renamed" }] },
    folders: { state: "available", rows: [] },
  }));
  const preview = createFixtureDestinationPreview(read);
  expect(await preview("admin", choice)).toMatchObject({
    state: "needs-review",
    profile: { state: "changed" },
    folder: { state: "missing" },
  });
  read.mockResolvedValueOnce({
    ...available,
    folders: { state: "unavailable" },
  });
  expect(await preview("admin", choice)).toMatchObject({
    state: "needs-review",
    profile: { state: "confirmed" },
    folder: { state: "unavailable" },
  });
});
