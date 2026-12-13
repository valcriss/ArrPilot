import { expect, test, vi } from "vitest";
import { createFixtureTitleBatchPreview } from "./fixture-title-discovery-batch.js";

const series = {
  searchId: "15109fc1-0dd8-4451-b5af-6a83633d520e",
  source: "sonarr-test",
  kind: "sonarr" as const,
  profile: { id: 2, name: "HD" },
  folder: { id: 3, path: "/test" },
  query: { title: "Test" },
  selected: {
    service: "tvdb" as const,
    id: 9,
    title: "Test série",
    originalTitle: null,
    year: 2020,
    seasons: [2],
  },
};
const movie = {
  ...series,
  kind: "radarr" as const,
  source: "radarr-test",
  selected: { ...series.selected, service: "tmdb" as const, seasons: null },
};
const signal = () => new AbortController().signal;
const good = (choice: typeof series | typeof movie) => ({
  source: choice.source,
  kind: choice.kind,
  state: "selected",
  candidate: choice.selected,
  destination: {
    source: choice.source,
    kind: choice.kind,
    state: "confirmed",
    profile: { state: "confirmed", value: choice.profile },
    folder: { state: "confirmed", value: choice.folder },
  },
  registration: { state: "not-observed" },
  mode: "preview-only",
});

test("supports both providers, checks each choice, and suppresses every same-destination duplicate", async () => {
  const recheck = vi.fn(async () => true);
  const observe = vi.fn(async ({ source }) => ({
    report: good(source === movie.source ? movie : series),
    stillVisible: recheck,
  }));
  const items = [
    series,
    movie,
    { ...movie, source: "radarr-second" },
    { ...movie, source: "radarr-second", profile: { id: 11, name: "4K" } },
  ];
  const output = await createFixtureTitleBatchPreview(observe)(
    { items },
    signal(),
  );
  expect(output?.items.map((item) => item.state)).toEqual([
    "preview",
    "preview",
    "duplicate",
    "duplicate",
  ]);
  expect(observe).toHaveBeenCalledTimes(2);
  expect(recheck).toHaveBeenCalledTimes(2);
});

test("preserves row order and isolates failed, stale, unauthorized, and conflicting observations", async () => {
  const states = ["changed", "conflict", "unavailable", "hidden"] as const;
  const items = states.map((state, index) => ({
    ...series,
    source: state,
    selected: { ...series.selected, id: index + 10 },
  }));
  const result = await createFixtureTitleBatchPreview(
    async ({ source, kind }) =>
      source === "hidden"
        ? null
        : {
            report: { source, kind, state: source },
            stillVisible: async () => true,
          },
  )({ items }, signal());
  expect(result).toEqual({
    mode: "preview-only",
    items: [
      { ordinal: 1, state: "changed" },
      { ordinal: 2, state: "conflict" },
      { ordinal: 3, state: "unavailable" },
      { ordinal: 4, state: "not-visible" },
    ],
  });
});

test("hides an earlier result when a later row changes its allowed binding", async () => {
  let allowed = true;
  const result = await createFixtureTitleBatchPreview(async ({ source }) => {
    if (source === series.source)
      return { report: good(series), stillVisible: async () => allowed };
    allowed = false;
    return { report: good(movie), stillVisible: async () => true };
  })({ items: [series, movie] }, signal());
  expect(result?.items[0]).toEqual({ ordinal: 1, state: "not-visible" });
  expect(result?.items[1]).toMatchObject({
    state: "preview",
    report: { candidate: { service: "tmdb" } },
  });
});

test("rejects mismatched results, a failed recheck, and oversized input without extra reads", async () => {
  const observe = vi.fn(async ({ source }) =>
    source === series.source
      ? { report: good(movie), stillVisible: async () => true }
      : {
          report: good(movie),
          stillVisible: async () => {
            throw new Error("Binding failed");
          },
        },
  );
  const batch = createFixtureTitleBatchPreview(observe);
  expect((await batch({ items: [series, movie] }, signal()))?.items).toEqual([
    { ordinal: 1, state: "not-visible" },
    { ordinal: 2, state: "not-visible" },
  ]);
  expect(await batch({ items: Array(9).fill(series) }, signal())).toBeNull();
  expect(await batch({ items: [series], command: "add" }, signal())).toBeNull();
  expect(observe).toHaveBeenCalledTimes(2);
});

test("an aborted batch never returns partial evidence", async () => {
  const controller = new AbortController();
  const observe = vi.fn(async () => {
    controller.abort();
    return { report: good(series), stillVisible: async () => true };
  });
  const result = await createFixtureTitleBatchPreview(observe)(
    { items: [series, movie] },
    controller.signal,
  );
  expect(result).toBeNull();
  expect(observe).toHaveBeenCalledTimes(1);
});
