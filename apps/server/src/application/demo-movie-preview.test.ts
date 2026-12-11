import { type DemoHealthResult } from "@arrpilot/core";
import { expect, test, vi } from "vitest";
import { createDemoMoviePreview } from "./demo-movie-preview.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const movieId = "demo-ambre-1989";
const movie = { id: movieId, title: "Le Signal d’Ambre", year: 1989 };
const row = (id: string, kind: "radarr" | "sonarr" = "radarr") => ({
  id,
  kind,
  state: "available" as const,
  checkedAt: "2026-12-11T00:00:00.000Z",
  itemCount: 0,
  changes: [],
  diagnostic: "clear" as const,
});
const a = row("radarr-main");
const b = row("radarr-west");
const series = row("sonarr-main", "sonarr");

const refs = {
  profiles: [{ id: 11, name: "Profil fictif" }],
  folders: [{ id: 31, path: "/demo/root" }],
};

test("a specific film and source must not silently fall back", async () => {
  const read = vi.fn(async () => refs);
  const preview = createDemoMoviePreview(
    async () => ({ sources: [a, b, series] }),
    read,
  );
  expect(await preview({ movieId: "demo-unknown" })).toEqual({
    state: "unknown-film",
  });
  expect(await preview({ movieId })).toEqual({
    state: "choose-destination",
    movie,
    choices: [a.id, b.id],
  });
  for (const source of ["radarr-hidden", series.id]) {
    expect(await preview({ movieId, source })).toEqual({
      state: "destination-unavailable",
      movie,
    });
  }
  expect(read).not.toHaveBeenCalled();
  expect(await preview({ movieId, source: b.id })).toEqual({
    state: "preview",
    movie,
    destination: b.id,
    profile: { id: 11, label: "Profil fictif" },
    folder: { id: 31, label: "/demo/root" },
    intent: null,
    minimumAvailability: null,
  });
  expect(read.mock.calls).toEqual([[b.id]]);
});

test("valid empty roots are not a failed settings read", async () => {
  const preview = createDemoMoviePreview(
    async () => ({ sources: [a, series] }),
    vi
      .fn()
      .mockResolvedValueOnce({ ...refs, folders: [] })
      .mockRejectedValueOnce(new Error("Fixture offline")),
  );
  expect(await preview({ movieId })).toEqual({
    state: "settings-incomplete",
    movie,
    destination: a.id,
    profile: { id: 11, label: "Profil fictif" },
    folder: null,
  });
  expect(await preview({ movieId })).toEqual({
    state: "settings-unavailable",
    movie,
    destination: a.id,
  });
});

test("a mid-read rights change suppresses results and never switches targets", async () => {
  let snapshot: DemoHealthResult | null = { sources: [a] };
  const reached = deferred<void>();
  const settled = deferred<unknown>();
  const read = vi.fn(async () => {
    reached.resolve();
    return settled.promise;
  });
  const preview = createDemoMoviePreview(async () => snapshot, read);
  const pending = preview({
    movieId,
    intent: "monitor-and-search",
    minimumAvailability: "released",
  });
  await reached.promise;
  snapshot = { sources: [b] };
  settled.resolve(refs);
  expect(await pending).toEqual({ state: "destination-unavailable", movie });
  expect(read.mock.calls).toEqual([[a.id]]);
  snapshot = { sources: [a, b] };
  expect(await preview({ movieId, source: a.id })).toMatchObject({
    state: "preview",
    movie,
    destination: a.id,
  });
  snapshot = null;
  expect(await preview({ movieId, source: a.id })).toBeNull();
});

test("the summary names a missing folder but does not permit an add", async () => {
  const preview = createDemoMoviePreview(
    async () => ({ sources: [a] }),
    async () => ({ ...refs, folders: [] }),
    async () => ({ state: "not-registered" }),
  );
  expect(
    await preview({
      movieId,
      intent: "unmonitored",
      minimumAvailability: "released",
    }),
  ).toMatchObject({
    state: "settings-incomplete",
    summary: { state: "missing-choices", missing: ["folder"] },
  });
});
