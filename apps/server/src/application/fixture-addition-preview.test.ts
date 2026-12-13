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
