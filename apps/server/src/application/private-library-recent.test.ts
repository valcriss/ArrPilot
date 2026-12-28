import { expect, test, vi } from "vitest";
import { readLibraryRowMetadata } from "./private-library-metadata.js";
import {
  createPrivateRecentlyAdded,
  matchesRecentlyAdded,
  privateRecentlyAddedInput,
  privateRecentlyAddedOutput,
  projectRecentlyAdded,
} from "./private-library-recent.js";
const mocks = vi.hoisted(() => ({
  active: vi.fn(),
  status: vi.fn(),
  catalogue: vi.fn(),
  stream: vi.fn(),
}));
vi.mock("./private-arr-draft-inspection.js", () => ({
  createPrivateRead: () => mocks.active,
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedPrivateWebCatalogue: () => mocks.catalogue,
  createVerifiedRadarrStreamProbe: () => mocks.stream,
}));
const source = "arr-11111111-1111-1111-1111-111111111111";
const now = new Date("2026-12-28T15:00:00.000Z");
const q = privateRecentlyAddedInput.parse({ source, days: 7 });
test("native registration date is distinct from release and never guessed", () => {
  expect(
    readLibraryRowMetadata({ added: "2026-12-20T14:00:00+01:00" }, "radarr"),
  ).toEqual({ nativeAddedAt: "2026-12-20T13:00:00.000Z" });
  for (const added of [
    "2026-12-15",
    "2026-02-30T00:00:00Z",
    "2026-12-20T14:00:00",
    null,
    0,
  ]) {
    expect(
      readLibraryRowMetadata(
        { added, digitalRelease: "2026-12-20T15:00:00Z" },
        "radarr",
      ),
    ).toEqual({});
  }
});
test("recent catalogue counts classify unknown, future, older and boundary independently, sort before paging", () => {
  const native = [
    { id: 1, title: "Unknown" },
    { id: 2, title: "Future", nativeAddedAt: "2026-12-28T15:00:00.001Z" },
    { id: 3, title: "Older", nativeAddedAt: "2026-12-21T14:59:59.999Z" },
    { id: 4, title: "Boundary", nativeAddedAt: "2026-12-21T15:00:00.000Z" },
    ...Array.from({ length: 21 }, (_, i) => ({
      id: 30 - i,
      title: "Recent",
      canonicalId: 100,
      nativeAddedAt: "2026-12-28T15:00:00.000Z",
    })),
  ];
  const first = projectRecentlyAdded(q, "radarr", native, now)!;
  expect(first).toMatchObject({
    observedCopies: 25,
    unknownDates: 1,
    futureDates: 1,
    olderDates: 1,
    total: 22,
    nextPage: 2,
  });
  expect(first.rows.map((r) => r.nativeId)).toEqual(
    Array.from({ length: 20 }, (_, i) => 10 + i),
  );
  const second = projectRecentlyAdded(
    { ...q, page: 2 },
    "radarr",
    native,
    now,
  )!;
  expect(second.rows.map((r) => r.nativeId)).toEqual([30, 4]);
  expect(second.nextPage).toBeNull();
  expect(
    privateRecentlyAddedOutput.safeParse({ ...first, unknownDates: 0 }).success,
  ).toBe(false);
  expect(
    projectRecentlyAdded(q, "sonarr", [native[0]!, native[0]!], now),
  ).toBeNull();
  expect(projectRecentlyAdded(q, "sonarr", [], now)).toMatchObject({
    total: 0,
    observedCopies: 0,
  });
});

test("source, window and page must match and oversize is refused", () => {
  const out = projectRecentlyAdded(q, "sonarr", [], now)!;
  expect(matchesRecentlyAdded(out, q)).toBe(true);
  expect(
    matchesRecentlyAdded(out, {
      ...q,
      source: "arr-00000000-0000-0000-0000-000000000002",
    }),
  ).toBe(false);
  expect(matchesRecentlyAdded(out, { ...q, days: 8 })).toBe(false);
  expect(matchesRecentlyAdded(out, { ...q, page: 2 })).toBe(false);
  expect(
    projectRecentlyAdded(
      q,
      "sonarr",
      Array.from({ length: 10001 }, (_, i) => ({
        id: i + 1,
        title: "Fixture",
      })),
      now,
    ),
  ).toBeNull();
  expect(privateRecentlyAddedInput.safeParse({ ...q, days: 91 }).success).toBe(
    false,
  );
});
test("read requires current admission, never returns revoked observations, limits concurrent full-catalogue reads", async () => {
  let allowed = true,
    resume!: () => void;
  let kind: "Sonarr" | "Radarr" = "Sonarr";
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const controller = new AbortController();
  const permission = {
    signal: controller.signal,
    stillSignedIn: async () => allowed,
  };
  mocks.active.mockReset().mockImplementation(async (_actor, id, p, fn) => {
    if (id !== source || !allowed) return { state: "draft-changed" };
    const value = await fn(
      {},
      { kind },
      { canContinue: async () => allowed && !p.signal.aborted },
      "fixture",
    );
    return allowed && !p.signal.aborted && value !== null
      ? { state: "available", value }
      : { state: "draft-changed" };
  });
  mocks.status.mockReset().mockResolvedValue({ state: "reachable" });
  mocks.catalogue.mockReset().mockImplementation(async () => {
    await gate;
    return { kind: "sonarr", library: { series: [] } };
  });
  mocks.stream
    .mockReset()
    .mockResolvedValue({ state: "movies-streamed", movies: [] });
  const read = createPrivateRecentlyAdded(
    {} as Parameters<typeof createPrivateRecentlyAdded>[0],
  );
  const first = read("actor", q, permission);
  expect(await read("actor", q, permission)).toBeNull();
  expect(mocks.active).toHaveBeenCalledTimes(1);
  allowed = false;
  resume();
  expect(await first).toBeNull();
  allowed = true;
  expect(await read("actor", q, permission)).toMatchObject({
    kind: "sonarr",
    total: 0,
  });
  kind = "Radarr";
  expect(await read("actor", q, permission)).toMatchObject({
    kind: "radarr",
    total: 0,
  });
  expect(mocks.stream).toHaveBeenCalledOnce();
  const before = mocks.status.mock.calls.length;
  expect(
    await read(
      "actor",
      { ...q, source: "arr-00000000-0000-0000-0000-000000000002" },
      permission,
    ),
  ).toBeNull();
  expect(mocks.status.mock.calls.length).toBe(before);
  controller.abort();
  expect(await read("actor", q, permission)).toBeNull();
});
