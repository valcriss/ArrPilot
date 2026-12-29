import { beforeEach, describe, expect, it, vi } from "vitest";
import { createActivePersonalCalendar } from "./active-personal-calendar.js";
import {
  privatePersonalCalendarInput,
  projectPrivatePersonalCalendar,
  type PersonalCalendarManifest,
} from "./private-personal-calendar.js";

const mocks = vi.hoisted(() => ({
  binding: vi.fn(),
  inspect: vi.fn(),
  read: vi.fn(),
}));
vi.mock("./private-arr-draft-inspection.js", () => ({
  createPrivateRead: () => mocks.binding,
  createPrivateArrDraftInspection: () => ({
    inspectPersonalMixedAgenda: mocks.inspect,
  }),
}));
vi.mock("./private-library-lists.js", async (original) => ({
  ...(await original<typeof import("./private-library-lists.js")>()),
  createPrivateLibraryLists: () => ({ read: mocks.read }),
}));

const listId = "00000000-0000-4000-8000-000000000001";
const sonarrSource = "arr-00000000-0000-4000-8000-000000000002";
const radarrSource = "arr-00000000-0000-4000-8000-000000000003";
const query = privatePersonalCalendarInput.parse({
  listId,
  sonarrSource,
  radarrSource,
  window: { from: "2026-12-29", to: "2027-01-03" },
  includeStatistics: true,
});
const manifest: PersonalCalendarManifest = {
  id: listId,
  kind: "favorites",
  version: 1,
  references: [],
};
const observed = { state: "observed", rows: [] } as const;
function list(version = 1) {
  return {
    state: "visible",
    list: {
      id: listId,
      name: "Private",
      kind: "favorites",
      version,
      createdAtMs: 1,
      updatedAtMs: 2,
      owned: true,
      canEdit: true,
      itemCount: 0,
      shared: false,
    },
    page: 1,
    total: 0,
    nextPage: null,
    items: [],
    recipients: [],
  };
}
function fixture() {
  const controller = new AbortController();
  const stillSignedIn = vi.fn(async () => true);
  const permission = { signal: controller.signal, stillSignedIn };
  const service = createActivePersonalCalendar(
    {} as Parameters<typeof createActivePersonalCalendar>[0],
  );
  const run = (input: unknown = query) => service("owner", input, permission);
  return { run, controller, stillSignedIn };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.binding.mockImplementation(
    async (
      _actor: unknown,
      source: string,
      _permission: unknown,
      observe: (
        a: unknown,
        b: { kind: string },
        c: unknown,
        rev: string,
      ) => Promise<string | null>,
    ) => {
      const value = await observe(
        null,
        { kind: source === sonarrSource ? "Sonarr" : "Radarr" },
        null,
        source,
      );
      return value === null
        ? { state: "unavailable" }
        : { state: "available", value };
    },
  );
  mocks.read.mockResolvedValue(list());
  mocks.inspect.mockResolvedValue(
    projectPrivatePersonalCalendar(query, manifest, observed, observed),
  );
});
describe("personal calendar current authorization and manifest fencing", () => {
  it("releases a valid result only after rereading the same manifest and both source bindings", async () => {
    const f = fixture();
    expect(await f.run()).toMatchObject({
      list: { id: listId, version: 1 },
      agenda: { totalMatches: 0 },
    });
    expect(mocks.read).toHaveBeenCalledTimes(2);
    expect(mocks.binding).toHaveBeenCalledTimes(8);
    expect(mocks.inspect).toHaveBeenCalledTimes(1);
  });
  it("denies invalid, cancelled or signed-out requests before source I/O", async () => {
    const f = fixture();
    expect(await f.run({ ...query, listId: "bad" })).toBeNull();
    f.stillSignedIn.mockResolvedValueOnce(false);
    expect(await f.run()).toBeNull();
    f.controller.abort();
    expect(await f.run()).toBeNull();
    expect(mocks.binding).not.toHaveBeenCalled();
    expect(mocks.inspect).not.toHaveBeenCalled();
  });
  it("does not read the list or inventory for an unavailable or incorrectly typed source", async () => {
    const f = fixture();
    mocks.binding.mockResolvedValueOnce({ state: "unavailable" });
    expect(await f.run()).toBeNull();
    mocks.binding
      .mockResolvedValueOnce({ state: "available", value: "sonarr" })
      .mockResolvedValueOnce({ state: "unavailable" });
    expect(await f.run()).toBeNull();
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.inspect).not.toHaveBeenCalled();
  });
  it("rejects a hidden list and a changed binding before native lookup", async () => {
    const f = fixture();
    mocks.read.mockResolvedValueOnce({ state: "not-visible" });
    expect(await f.run()).toBeNull();
    mocks.binding
      .mockResolvedValueOnce({ state: "available", value: "old" })
      .mockResolvedValueOnce({ state: "available", value: "old" });
    expect(await f.run()).toBeNull();
    expect(mocks.inspect).not.toHaveBeenCalled();
  });
  it("rejects malformed or mismatched native data, revision loss after native, or a changed list version", async () => {
    const f = fixture();
    mocks.inspect.mockResolvedValueOnce(null);
    expect(await f.run()).toBeNull();
    const wrong = projectPrivatePersonalCalendar(
      query,
      manifest,
      observed,
      observed,
    )!;
    mocks.inspect.mockResolvedValueOnce({
      ...wrong,
      list: { ...wrong.list, id: "00000000-0000-4000-8000-000000000004" },
    });
    expect(await f.run()).toBeNull();
    mocks.inspect.mockImplementationOnce(async () => {
      mocks.binding.mockResolvedValueOnce({ state: "unavailable" });
      return wrong;
    });
    expect(await f.run()).toBeNull();
    mocks.read.mockResolvedValueOnce(list(1)).mockResolvedValueOnce(list(2));
    expect(await f.run()).toBeNull();
    expect(await f.run()).toMatchObject({ list: { version: 1 } });
  });
  it("fails closed when the second manifest disappears or permission changes during the read", async () => {
    const f = fixture();
    mocks.read
      .mockResolvedValueOnce(list())
      .mockResolvedValueOnce({ state: "not-visible" });
    expect(await f.run()).toBeNull();
    mocks.read
      .mockImplementationOnce(async () => list())
      .mockImplementationOnce(async () => {
        f.stillSignedIn.mockResolvedValue(false);
        return list();
      });
    expect(await f.run()).toBeNull();
  });
  it("catches backend errors and releases the bounded in-flight slot", async () => {
    const f = fixture();
    mocks.inspect.mockRejectedValueOnce(new Error("fixture unavailable"));
    expect(await f.run()).toBeNull();
    expect(await f.run()).not.toBeNull();
  });
});
