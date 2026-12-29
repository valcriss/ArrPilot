import { beforeEach, describe, expect, it, vi } from "vitest";
import { createActiveWatchCalendar } from "./active-watch-calendar.js";
import { projectPrivateSonarrCalendar } from "./private-sonarr-calendar.js";
import { privateWatchCalendarInput } from "./private-watch-calendar.js";
import type { SelectedGroupedCalendarObservation } from "./private-grouped-calendar.js";
import type { z } from "zod";
import type { watchTarget } from "./private-library-watch-projection.js";
const mocks = vi.hoisted(() => ({
  observe: vi.fn(),
  binding: vi.fn(),
  batch: vi.fn(),
}));
vi.mock("./private-arr-draft-inspection.js", () => ({
  createPrivateArrDraftInspection: () => ({
    readGroupedAgendaObservations: mocks.observe,
  }),
  createPrivateRead: () => mocks.binding,
}));
const sonarr = "arr-00000000-0000-4000-8000-000000000001",
  radarr = "arr-00000000-0000-4000-8000-000000000002";
const q = privateWatchCalendarInput.parse({
  sources: [
    { source: sonarr, kind: "sonarr" },
    { source: radarr, kind: "radarr" },
  ],
  window: { from: "2026-12-29", to: "2027-01-03" },
  watchStatus: "watched",
});
const observations: SelectedGroupedCalendarObservation[] = [
  {
    source: sonarr,
    kind: "sonarr",
    observation: {
      state: "observed",
      rows: projectPrivateSonarrCalendar(
        [
          {
            seriesId: 2,
            seasonNumber: 1,
            episodeNumber: 1,
            airDateUtc: "2026-12-30T12:00:00Z",
            monitored: true,
            hasFile: false,
            series: { id: 2, title: "Fixture", tvdbId: 401, monitored: true },
          },
        ],
        q.window,
      )!,
    },
  },
  {
    source: radarr,
    kind: "radarr",
    observation: {
      state: "observed",
      rows: [
        {
          id: 1,
          canonicalId: 402,
          title: "Film",
          year: 2026,
          monitored: true,
          hasFile: true,
          releaseDates: { digitalOn: "2026-12-31" },
        },
      ],
    },
  },
];
type Target = z.infer<typeof watchTarget>;
function result(targets: Target[], version = 1, status = "watched") {
  return {
    state: "batch",
    entries: targets.map((target) => ({
      target,
      status,
      version,
      updatedAtMs: 1,
    })),
  };
}
function fixture() {
  const controller = new AbortController(),
    stillSignedIn = vi.fn(async () => true);
  const read = createActiveWatchCalendar({
    store: { runLibraryWatchStatus: mocks.batch },
  } as unknown as Parameters<typeof createActiveWatchCalendar>[0]);
  return {
    run: (input: unknown = q) =>
      read("owner", input, { signal: controller.signal, stillSignedIn }),
    controller,
    stillSignedIn,
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.observe.mockResolvedValue({
    observed: observations,
    revisions: new Map([
      [sonarr, "a"],
      [radarr, "b"],
    ]),
  });
  mocks.binding.mockImplementation(
    async (
      _actor: unknown,
      source: string,
      _permission: unknown,
      observe: (
        a: unknown,
        b: unknown,
        c: { canContinue: () => Promise<boolean> },
        revision: string,
      ) => Promise<unknown>,
    ) => {
      const value = await observe(
        null,
        null,
        { canContinue: async () => true },
        source === sonarr ? "a" : "b",
      );
      return value === null
        ? { state: "unavailable" }
        : { state: "available", value };
    },
  );
  mocks.batch.mockImplementation(
    async (_a: unknown, _op: unknown, x: { targets: Target[] }) =>
      result(x.targets),
  );
});
describe("current account watch calendar batch fence", () => {
  it("reads exact native targets twice, preserves source revision and never saves", async () => {
    const f = fixture();
    expect(await f.run()).toMatchObject({
      totalMatches: 2,
      totalCopies: 2,
      watch: { status: "watched" },
    });
    expect(mocks.batch).toHaveBeenCalledTimes(4);
    expect(mocks.binding).toHaveBeenCalledTimes(6);
    expect(
      mocks.batch.mock.calls.every(
        (c) => c[0] === "owner" && c[1] === "read-batch",
      ),
    ).toBe(true);
    expect(mocks.batch.mock.calls[0]?.[2].targets).toEqual([
      { kind: "episode", canonicalId: 401, seasonNumber: 1, episodeNumber: 1 },
    ]);
    expect(mocks.batch.mock.calls[1]?.[2].targets).toEqual([
      { kind: "film", canonicalId: 402 },
    ]);
  });
  it("does not read account declarations for a source without current native observation", async () => {
    const f = fixture();
    mocks.observe.mockResolvedValueOnce({
      observed: [
        observations[0],
        {
          source: radarr,
          kind: "radarr",
          observation: { state: "unavailable" },
        },
      ],
      revisions: new Map([[sonarr, "a"]]),
    });
    expect(await f.run()).toMatchObject({
      state: "partial",
      watch: { sources: [{ matched: 1 }, { matched: null }] },
    });
    expect(mocks.batch).toHaveBeenCalledTimes(2);
    expect(mocks.batch.mock.calls.every((c) => c[2].source === sonarr)).toBe(
      true,
    );
  });
  it("fails closed if a binding, watch declaration or response changes before release", async () => {
    const f = fixture();
    mocks.binding.mockResolvedValueOnce({ state: "unavailable" });
    expect(await f.run()).toBeNull();
    expect(mocks.batch).not.toHaveBeenCalled();
    mocks.batch.mockResolvedValueOnce({ state: "batch", entries: [] });
    expect(await f.run()).toBeNull();
    mocks.batch
      .mockImplementationOnce(
        async (_a: unknown, _o: unknown, x: { targets: Target[] }) =>
          result(x.targets),
      )
      .mockImplementationOnce(
        async (_a: unknown, _o: unknown, x: { targets: Target[] }) =>
          result(x.targets),
      )
      .mockImplementationOnce(
        async (_a: unknown, _o: unknown, x: { targets: Target[] }) =>
          result(x.targets, 2, "abandoned"),
      );
    expect(await f.run()).toBeNull();
    expect(await f.run()).not.toBeNull();
  });
  it("rejects malformed, aborted and revoked requests and releases slot after exceptions", async () => {
    const f = fixture();
    expect(await f.run({ ...q, watchStatus: "guessed" })).toBeNull();
    expect(mocks.observe).not.toHaveBeenCalled();
    mocks.observe.mockRejectedValueOnce(new Error("unavailable"));
    expect(await f.run()).toBeNull();
    f.stillSignedIn.mockResolvedValueOnce(false);
    expect(await f.run()).toBeNull();
    f.controller.abort();
    expect(await f.run()).toBeNull();
  });
});
