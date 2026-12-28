import { expect, test, vi } from "vitest";
import {
  createPrivateLibraryLists,
  libraryListReadInput,
  libraryListWriteInput,
  libraryListOutput,
  matchesLibraryList,
  projectListPresence,
} from "./private-library-lists.js";
const mocks = vi.hoisted(() => ({
  withActive: vi.fn(),
  status: vi.fn(),
  catalogue: vi.fn(),
  stream: vi.fn(),
}));
vi.mock("./private-arr-draft-inspection.js", () => ({
  createPrivateRead: () => mocks.withActive,
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedPrivateWebCatalogue: () => mocks.catalogue,
  createVerifiedRadarrStreamProbe: () => mocks.stream,
}));
const source = "arr-00000000-0000-0000-0000-000000000001";
const listId = "11111111-1111-4111-8111-111111111111";
const summary = {
  id: listId,
  name: "My list",
  kind: "custom" as const,
  version: 2,
  createdAtMs: 1000,
  updatedAtMs: 2000,
  owned: true,
  canEdit: true,
  itemCount: 1,
  shared: false,
};
const query = {
  source,
  operation: { action: "read" as const, listId, page: 1 },
};
const result = {
  state: "visible" as const,
  list: summary,
  items: [
    {
      kind: "film" as const,
      canonicalId: 20,
      title: null,
      position: 1,
      addedAtMs: 1000,
    },
  ],
  page: 1,
  total: 1,
  nextPage: null,
  recipients: [],
};
test("list input is exact, writes require explicit confirmation and a bounded CAS", () => {
  expect(libraryListReadInput.safeParse(query).success).toBe(true);
  expect(
    libraryListReadInput.safeParse({ ...query, actor: "foreign" }).success,
  ).toBe(false);
  const mutation = {
    source,
    operation: { action: "delete", listId, expectedVersion: 2 },
  };
  expect(libraryListWriteInput.safeParse(mutation).success).toBe(false);
  expect(
    libraryListWriteInput.safeParse({ ...mutation, confirmedByUser: true })
      .success,
  ).toBe(true);
  expect(
    libraryListWriteInput.safeParse({
      ...mutation,
      confirmedByUser: true,
      operation: { ...mutation.operation, expectedVersion: 0 },
    }).success,
  ).toBe(false);
});
test("list page proof is exact and never exposes recipient IDs on shared records", () => {
  expect(matchesLibraryList(libraryListOutput.parse(result), query)).toBe(true);
  expect(
    matchesLibraryList(
      libraryListOutput.parse({
        ...result,
        list: { ...summary, owned: false, canEdit: false },
        recipients: ["third-party"],
      }),
      query,
    ),
  ).toBe(false);
  expect(
    matchesLibraryList(
      libraryListOutput.parse({
        ...result,
        items: [{ ...result.items[0], position: 2 }],
      }),
      query,
    ),
  ).toBe(false);
  expect(
    libraryListOutput.safeParse({
      ...result,
      items: [{ ...result.items[0], nativeId: 99 }],
    }).success,
  ).toBe(false);
});
test("presence matches only external identity in selected source; missing identity makes absence unknown", () => {
  const items = [
    { kind: "film" as const, canonicalId: 20, position: 1 },
    { kind: "film" as const, canonicalId: 21, position: 2 },
    { kind: "series" as const, canonicalId: 20, position: 3 },
  ];
  expect(
    projectListPresence(items, "radarr", [{ canonicalId: 20 }, {}]).map(
      (x) => x.state,
    ),
  ).toEqual(["registered", "unknown", "other-kind"]);
  expect(
    projectListPresence(items, "radarr", [{ canonicalId: 20 }]).map(
      (x) => x.state,
    ),
  ).toEqual(["registered", "not-registered-in-observed-source", "other-kind"]);
});
test("list reads require currently authorized exact source and current sign-in, writes pass the guard to the lease", async () => {
  const store = { runLibraryPersonalList: vi.fn(async () => result) };
  const service = createPrivateLibraryLists({ store } as unknown as Parameters<
    typeof createPrivateLibraryLists
  >[0]);
  const permit = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  mocks.withActive.mockReset().mockImplementation(async (_a, _s, _p, fn) => ({
    state: "available",
    value: await fn({}, {}, { canContinue: async () => true }, "a".repeat(64)),
  }));
  expect(await service.read("member", query, permit)).toEqual(result);
  expect(store.runLibraryPersonalList).toHaveBeenLastCalledWith(
    "member",
    "read",
    { source, revision: "a".repeat(64), listId, page: 1 },
  );
  expect(
    await service.read("member", query, {
      ...permit,
      stillSignedIn: async () => false,
    }),
  ).toEqual({ state: "unavailable" });
  expect(
    await service.save(
      "member",
      {
        source,
        confirmedByUser: true,
        operation: { action: "delete", listId, expectedVersion: 2 },
      },
      permit,
    ),
  ).toEqual({ state: "unavailable" });
  const guard = () => new Uint8Array(32);
  store.runLibraryPersonalList.mockResolvedValueOnce({
    state: "deleted",
    listId,
  } as never);
  expect(
    await service.save(
      "member",
      {
        source,
        confirmedByUser: true,
        operation: { action: "delete", listId, expectedVersion: 2 },
      },
      permit,
      undefined,
      guard,
    ),
  ).toEqual({ state: "deleted", listId });
  expect(store.runLibraryPersonalList).toHaveBeenLastCalledWith(
    "member",
    "delete",
    { source, revision: "a".repeat(64), listId, expectedVersion: 2 },
    undefined,
    guard,
  );
});

test("presence is a fresh bounded observation, revalidates the visible list after native read and refuses overlap", async () => {
  const store = { runLibraryPersonalList: vi.fn(async () => result) };
  const service = createPrivateLibraryLists({ store } as unknown as Parameters<
    typeof createPrivateLibraryLists
  >[0]);
  const permit = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  const q = { source, listId, page: 1 };
  mocks.withActive.mockReset().mockImplementation(async (_a, _s, _p, fn) => ({
    state: "available",
    value: await fn(
      {},
      { kind: "Radarr" },
      { canContinue: async () => true },
      "a".repeat(64),
    ),
  }));
  mocks.status.mockReset().mockResolvedValue({ state: "reachable" });
  mocks.stream.mockReset().mockResolvedValue({
    state: "movies-streamed",
    movies: [{ canonicalId: 20 }],
  });
  expect(await service.presence("member", q, permit)).toMatchObject({
    source,
    listId,
    page: 1,
    version: 2,
    rows: [{ kind: "film", canonicalId: 20, position: 1, state: "registered" }],
  });
  expect(mocks.stream).toHaveBeenCalledOnce();
  store.runLibraryPersonalList
    .mockResolvedValueOnce(result)
    .mockResolvedValueOnce({ ...result, list: { ...summary, version: 3 } });
  expect(await service.presence("member", q, permit)).toBeNull();
  mocks.status.mockResolvedValueOnce({ state: "unavailable" });
  expect(await service.presence("member", q, permit)).toBeNull();
  let release!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  mocks.stream.mockImplementationOnce(async () => {
    await wait;
    return { state: "movies-streamed", movies: [{ canonicalId: 20 }] };
  });
  const first = service.presence("member", q, permit);
  expect(await service.presence("member", q, permit)).toBeNull();
  release();
  expect(await first).not.toBeNull();
  store.runLibraryPersonalList.mockResolvedValueOnce({
    state: "not-visible",
  } as never);
  expect(await service.presence("member", q, permit)).toBeNull();
});
